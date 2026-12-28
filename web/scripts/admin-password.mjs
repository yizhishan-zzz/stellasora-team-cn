import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { pbkdf2Sync, randomBytes } from 'node:crypto'
import { writeFile, rename } from 'node:fs/promises'

if (!process.stdin.isTTY) throw new Error('请在交互式终端中运行')
// 由终端接收输入，丢弃回显，避免密码进入命令历史或日志。
const hidden = new Writable({ write(_chunk, _encoding, done) { done() } })
const prompt = createInterface({ input: process.stdin, output: hidden, terminal: true })
prompt.on('SIGINT', () => process.exit(130))
async function ask(label) {
  process.stdout.write(label)
  const value = await prompt.question('')
  process.stdout.write('\n')
  return value
}
try {
  const password = await ask('本地管理员新密码（至少 12 位，输入不显示）：')
  if (password.trim().length < 12) throw new Error('密码过短，未更改配置')
  if (password !== await ask('请再次输入：')) throw new Error('两次密码不一致，未更改配置')
  const salt = randomBytes(16)
  const iterations = 600000
  const hash = pbkdf2Sync(password, salt, iterations, 32, 'sha256')
  const file = '.admin-auth.local'
  const temp = file + '.' + randomBytes(8).toString('hex')
  await writeFile(temp, JSON.stringify({ salt: salt.toString('base64'), iterations, hash: hash.toString('base64') }), { flag: 'wx', mode: 0o600 })
  await rename(temp, file)
  console.info('本地密码已设置，请在开发站点使用新密码登录。')
} finally {
  prompt.close()
}
