const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { ENTITY_TYPE } = require('../src/config/constants');
const { processUplinkPipeline } = require('../src/uplink/processUplinkPipeline');
const { buildDemoDataset } = require('../src/demo/demoFixtures');

const ROOT_DIR = path.resolve(__dirname, '..');

const CONTEXT_PATH = path.join(ROOT_DIR, 'stellio/customContext/SmartThermostat-context.jsonld');
const FIELDS_PATH = path.join(ROOT_DIR, 'stellio/customDataModels/Infrastructure/smartethermostate/SmartThermostat-fields.jsonld');
const SCHEMA_PATH = path.join(ROOT_DIR, 'stellio/customDataModels/Infrastructure/smartethermostate/SmartThermostat.json');

test('Alle drei Stellio-Kontextdateien sind valides JSON und verwenden konsistent den Typ SmartThermostat', () => {
  const contextJson = JSON.parse(fs.readFileSync(CONTEXT_PATH, 'utf8'));
  const fieldsJson = JSON.parse(fs.readFileSync(FIELDS_PATH, 'utf8'));
  const schemaJson = JSON.parse(fs.readFileSync(SCHEMA_PATH, 'utf8'));

  assert.equal(ENTITY_TYPE, 'SmartThermostat');
  assert.equal(
    contextJson['@context'][ENTITY_TYPE],
    'https://context.{{ DOMAIN }}/customDataModels/Infrastructure/smartethermostate/SmartThermostat'
  );
  assert.equal(contextJson['@context'].id, '@id');
  assert.equal(contextJson['@context'].type, '@type');

  assert.equal(
    fieldsJson['$id'],
    'https://context.{{ DOMAIN }}/customDataModels/Infrastructure/smartethermostate/SmartThermostat-fields.jsonld'
  );
  assert.ok(fieldsJson.definitions.type.includes(ENTITY_TYPE));

  assert.equal(
    schemaJson['$id'],
    'https://context.{{ DOMAIN }}/customDataModels/Infrastructure/smartethermostate/SmartThermostat'
  );
  const propSection = schemaJson.allOf.find((part) => part.properties && part.properties.type);
  assert.ok(propSection);
  assert.deepEqual(propSection.properties.type.enum, [ENTITY_TYPE]);
});

test('Jedes von buildNgsiLdEntity erzeugte Attribut ist vollstaendig in Context, Fields und JSON-Schema definiert', () => {
  const contextMap = JSON.parse(fs.readFileSync(CONTEXT_PATH, 'utf8'))['@context'];
  const fieldDefs = JSON.parse(fs.readFileSync(FIELDS_PATH, 'utf8')).definitions;
  const schemaJson = JSON.parse(fs.readFileSync(SCHEMA_PATH, 'utf8'));
  const schemaProps = schemaJson.allOf.find((part) => part.properties && part.properties.type).properties;

  // GSMA-Commons / Location-Commons Eigenschaften aus der Olpe-Vorlage laden
  const commonSchema = JSON.parse(
    fs.readFileSync(
      path.join(
        ROOT_DIR,
        'Projektbeschreibung/Beispiele/Stellio/olpe-context-hoster-staging 2/customContext/smartdatamodels-common-schema.jsonld'
      ),
      'utf8'
    )
  );
  const inheritedProps = {
    ...commonSchema.definitions['GSMA-Commons'].properties,
    ...commonSchema.definitions['Location-Commons'].properties,
    ...commonSchema.definitions['PhysicalObject-Commons'].properties
  };

  const demo = buildDemoDataset(new Date('2026-12-10T12:00:00Z'));

  // Alle drei Geraetefamilien inkl. optionaler Metadaten (location, description, controlledAsset) durchlaufen lassen
  const entities = demo.uplinks.map((uplink, idx) => {
    const devId = uplink.end_device_ids.device_id;
    const res = processUplinkPipeline(uplink, {
      deviceMetadata: {
        ...demo.metadataByDevice[devId],
        location: { type: 'Point', coordinates: [7.8522 + idx * 0.001, 51.0285] },
        controlledAsset: ['Gebaeude-Olpe']
      },
      contextDomain: 'olpe.example.org'
    });
    assert.equal(res.ok, true);
    return res.ngsiLdEntity;
  });

  const emittedAttrs = new Set();
  for (const entity of entities) {
    assert.equal(entity.type, ENTITY_TYPE);
    assert.equal(
      entity['@context'][0],
      'https://context.olpe.example.org/customContext/SmartThermostat-context.jsonld'
    );
    for (const key of Object.keys(entity)) {
      if (key === '@context' || key === 'id' || key === 'type') {
        continue;
      }
      emittedAttrs.add(key);
    }
  }

  for (const attr of emittedAttrs) {
    assert.equal(
      contextMap[attr],
      `https://context.{{ DOMAIN }}/customDataModels/Infrastructure/smartethermostate/SmartThermostat-fields.jsonld#/definitions/${attr}`,
      `Attribut "${attr}" fehlt oder hat falsche URL in SmartThermostat-context.jsonld`
    );
    assert.ok(
      typeof fieldDefs[attr] === 'string' && fieldDefs[attr].length > 0,
      `Attribut "${attr}" fehlt in SmartThermostat-fields.jsonld`
    );
    assert.ok(
      schemaProps[attr] || inheritedProps[attr],
      `Attribut "${attr}" fehlt im JSON-Schema SmartThermostat.json`
    );
  }
});
