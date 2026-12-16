import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

// Run on the release owner's machine after collecting both CI artifacts. CI gets only the public key.
const [tag, directory] = process.argv.slice(2)
if (!/^v\d+\.\d+\.\d+-direct\.\d+$/.test(tag) || !directory) {
  throw new Error('Expected a Direct release tag and artifact directory')
}
const privateKey = createPrivateKey({
  key: Buffer.from(process.env.DIRECT_UPDATE_PRIVATE_KEY ?? '', 'base64'),
  format: 'der',
  type: 'pkcs8'
})
if (
  privateKey.asymmetricKeyType !== 'ed25519' ||
  createPublicKey(privateKey).export({ type: 'spki', format: 'der' }).toString('base64') !==
    process.env.DIRECT_UPDATE_PUBLIC_KEY
) {
  throw new Error('The signing key does not match the Direct build public key')
}
const sums = []
const assets = []
for (const name of [
  'Orca-Direct-macOS-arm64.zip',
  'Orca-Direct-macOS-arm64.pkg',
  'Orca-Direct-Windows-x64-Setup.exe'
]) {
  const hash = createHash('sha256')
  const file = createReadStream(join(directory, name))
  for await (const chunk of file) {
    hash.update(chunk)
  }
  if (!file.bytesRead) {
    throw new Error(`Empty release artifact: ${name}`)
  }
  const sha256 = hash.digest('hex')
  assets.push({ name, size: file.bytesRead, sha256 })
  sums.push(`${sha256}  ${name}\n`)
}
const payload = JSON.stringify({ product: 'dev.orca.direct', tag, assets })
const signature = sign(null, Buffer.from(payload), privateKey).toString('base64')
await writeFile(join(directory, 'Direct-update.json'), JSON.stringify({ payload, signature }), {
  flag: 'wx'
})
await writeFile(join(directory, 'SHA256SUMS.txt'), sums.join(''), { flag: 'wx' })
