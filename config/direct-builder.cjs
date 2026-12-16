const { createPublicKey } = require('node:crypto')
const config = require('./electron-builder.config.cjs')

const directUpdateKey = process.env.DIRECT_UPDATE_PUBLIC_KEY
if (directUpdateKey) {
  const key = createPublicKey({
    key: Buffer.from(directUpdateKey, 'base64'),
    type: 'spki',
    format: 'der'
  })
  if (
    key.asymmetricKeyType !== 'ed25519' ||
    key.export({ type: 'spki', format: 'der' }).toString('base64') !== directUpdateKey
  ) {
    throw new Error('Invalid Direct update public key')
  }
  config.mac.extraResources.push({ from: 'dist/direct-update', to: 'bin/direct-update' })
}

config.appId = 'dev.orca.direct'
config.productName = 'Orca Direct'
config.extraMetadata = {
  ...config.extraMetadata,
  name: 'orca-direct',
  productName: config.productName,
  directUpdateKey
}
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
