const { downloadArtifact } = require('@electron/get');
downloadArtifact({ version: '45.8.3', platform: 'darwin', arch: 'arm64', artifactName: 'electron' }).then((p) => console.log(p));
