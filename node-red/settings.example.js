/**
 * @file settings.example.js
 * @description Beispiel-Konfiguration fuer Node-RED mit persistentem Dateisystem-Kontext
 * (localfilesystem), damit Thermostatzustaende, Raumnamen, Zeitplaene und das Fehlerprotokoll
 * bei einem Neustart von Node-RED erhalten bleiben.
 */

module.exports = {
  flowFile: 'flows.json',
  flowFilePretty: true,
  uiPort: process.env.PORT || 1880,
  diagnostics: {
    enabled: true,
    ui: true
  },
  runtimeMetricInterval: 0,
  contextStorage: {
    default: {
      module: 'localfilesystem'
    }
  },
  exportGlobalContextKeys: false,
  logging: {
    console: {
      level: 'info',
      metrics: false,
      audit: false
    }
  },
  editorTheme: {
    page: {
      title: 'Smarte Thermostate – Node-RED'
    },
    projects: {
      enabled: false
    }
  },
  functionGlobalContext: {
    crypto: require('crypto')
  }
};
