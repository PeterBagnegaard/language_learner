const fs = require('node:fs');
const path = require('node:path');
const {
  withDangerousMod,
  withMainApplication,
} = require('@expo/config-plugins');

function withRecorderMainApplication(config) {
  return withMainApplication(config, (modConfig) => {
    if (modConfig.modResults.language !== 'kt') {
      throw new Error('WebRtcPcmRecorder requires a Kotlin MainApplication');
    }

    let contents = modConfig.modResults.contents;
    if (!contents.includes('WebRtcPcmRecorderPackage()')) {
      contents = contents.replace(
        '// Packages that cannot be autolinked yet can be added manually here, for example:',
        '// Packages that cannot be autolinked yet can be added manually here, for example:\n          add(0, WebRtcPcmRecorderPackage())',
      );
    }
    modConfig.modResults.contents = contents;
    return modConfig;
  });
}

function withRecorderSources(config) {
  return withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const packageName = modConfig.android?.package;
      if (!packageName) throw new Error('Android package name is required');

      const sourceDirectory = path.join(
        modConfig.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'java',
        ...packageName.split('.'),
      );
      await fs.promises.mkdir(sourceDirectory, { recursive: true });

      for (const name of ['WebRtcPcmRecorder', 'WebRtcPcmRecorderModule']) {
        const templatePath = path.join(
          __dirname,
          'android',
          `${name}.kt.template`,
        );
        const template = await fs.promises.readFile(templatePath, 'utf8');
        await fs.promises.writeFile(
          path.join(sourceDirectory, `${name}.kt`),
          template.replaceAll('__PACKAGE__', packageName),
        );
      }
      return modConfig;
    },
  ]);
}

module.exports = function withWebRtcPcmRecorder(config) {
  config = withRecorderMainApplication(config);
  return withRecorderSources(config);
};
