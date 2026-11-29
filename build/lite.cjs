const { build } = require('../package.json')

module.exports = {
  ...build,
  extends: null,
  compression: 'normal',
  appId: 'dev.modmind.desktop.lite',
  productName: 'ModMind Lite',
  extraMetadata: { name: 'modmind-lite', productName: 'ModMind Lite', version: '2.0.12' },
  protocols: [],
  directories: { output: 'release-lite-windows' },
  files: [...build.files.filter(file => file !== 'out/**/*'), { from: 'out-lite', to: 'out', filter: ['**/*'] }],
  extraResources: [...build.extraResources.filter(entry => !['developer-kit', 'reinstall-app.ps1'].includes(entry.to)),
    { from: 'feature-plugin-dist/testing.mmfeature', to: 'testing-local.mmfeature' },
    { from: 'feature-plugin-dist/shader-testing.mmfeature', to: 'shader-testing-local.mmfeature' }],
  win: { target: 'zip', icon: build.win.icon, artifactName: 'ModMind-Lite-${version}-win-${arch}.${ext}' },
  publish: null
}
