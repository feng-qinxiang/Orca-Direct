const config = require('./electron-builder.config.cjs')

config.appId = 'dev.orca.direct'
config.productName = 'Orca Direct'
config.extraMetadata = { ...config.extraMetadata, name: 'orca-direct', productName: config.productName }
config.protocols = []
config.publish = null
config.mac.identity = null
config.win.executableName = config.productName
delete config.win.signtoolOptions
// The upstream hooks manage Orca's own daemon and file associations.
config.nsis.include = require.resolve('./nsis/direct-installer.nsh')
config.nsis.oneClick = false
config.nsis.allowToChangeInstallationDirectory = true
config.nsis.runAfterFinish = false
config.nsis.artifactName = 'Orca-Direct-Windows-x64-Setup.exe'
module.exports = config
