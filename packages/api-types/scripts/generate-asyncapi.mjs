// Generates the AsyncAPI documents from the message catalogue into
// dist/asyncapi/<id>.json. Runs after tsc as part of `build`, and fails the
// build when a document is invalid or an example fails its schema.
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { Parser } = require('@asyncapi/parser');
const Ajv = require('ajv');
const addFormats = require('ajv-formats');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(
  readFileSync(path.join(root, 'package.json'), 'utf8'),
);
const { catalogues, toAsyncApi } = require(path.join(
  root,
  'dist/api/catalogue/index.js',
));

// AsyncAPI's `discriminator` is a plain property name; ajv must ignore it
const ajv = new Ajv({ strict: false, allErrors: true });
addFormats(ajv);
const parser = new Parser();
const outDir = path.join(root, 'dist/asyncapi');
mkdirSync(outDir, { recursive: true });

// examples are checked against zod when generating; this checks them again
// against the JSON Schema partners will read
const exampleErrors = (doc) =>
  Object.values(doc.channels).flatMap((channel) =>
    Object.values(channel.messages).flatMap((message) =>
      (message.examples ?? []).flatMap(({ payload }) =>
        ajv.validate(message.payload, payload)
          ? []
          : [`${message.name}: ${ajv.errorsText(ajv.errors)}`],
      ),
    ),
  );

let failed = false;
for (const catalogue of catalogues) {
  const doc = toAsyncApi(catalogue, version);
  const errors = exampleErrors(doc);
  const { diagnostics } = await parser.parse(JSON.stringify(doc));
  for (const d of diagnostics) {
    // severity 0 = error, 1 = warning
    if (d.severity === 0)
      errors.push(`${d.code}: ${d.message} at ${d.path.join('/')}`);
    else if (d.severity === 1) {
      console.warn(
        `asyncapi ${catalogue.id}: warning ${d.code}: ${
          d.message
        } at ${d.path.join('/')}`,
      );
    }
  }
  if (errors.length) {
    failed = true;
    for (const e of errors) console.error(`asyncapi ${catalogue.id}: ${e}`);
    continue;
  }
  writeFileSync(
    path.join(outDir, `${catalogue.id}.json`),
    JSON.stringify(doc, null, 2) + '\n',
  );
  console.log(`asyncapi ${catalogue.id}: written`);
}
if (failed) process.exit(1);
