// index.js
import express from 'express'
import cors from 'cors'
import {
  makeWASocket,
  fetchLatestBaileysVersion,
  useMultiFileAuthState
} from '@whiskeysockets/baileys'
import { Boom } from '@hapi/boom'
import qrcode from 'qrcode-terminal'

const app = express()

// --- MIDDLEWARE ---
app.use(cors())
app.use(express.json())

// --- ИНИЦИАЛИЗАЦИЯ SOCKETA WhatsApp ---
async function startSock() {
  const { version } = await fetchLatestBaileysVersion()
  const { state, saveCreds } = await useMultiFileAuthState('auth_info_baileys')

  const sock = makeWASocket({ auth: state, version })

  sock.ev.on('creds.update', saveCreds)
  sock.ev.on('connection.update', update => {
    const { connection, qr, lastDisconnect } = update

    if (qr) {
      console.log('\n\n📱 Сканируйте этот QR код через WhatsApp:\n')
      qrcode.generate(qr, { small: true })
    }

    if (connection === 'close') {
      const err = lastDisconnect?.error
      const shouldReconnect = !(err instanceof Boom && err.output?.statusCode === 401)
      console.log('Connection closed', err, '— reconnecting?', shouldReconnect)
      if (shouldReconnect) startSock()
    }

    if (connection === 'open') {
      console.log('✅ Успешно подключились к WhatsApp Web\n')
    }
  })

  // --- ЭНДПОИНТ /check ---
  app.post('/check', async (req, res) => {
    console.log(`[${new Date().toISOString()}] Получен /check, body:`, req.body)

    const list = req.body?.numbers
    if (!Array.isArray(list)) {
      console.warn('⚠️ Некорректный запрос, ожидался массив numbers')
      return res.status(400).json({ error: 'Expected JSON { numbers: ["+7123...", ...] }' })
    }

    const results = {}
    await Promise.all(
      list.map(async num => {
        try {
          const digits = num.replace(/\D/g, '')
          // безопасно обрабатываем ответ
          const resp = await sock.onWhatsApp(digits)  // возвращает массив
          if (Array.isArray(resp) && resp.length > 0 && typeof resp[0].exists === 'boolean') {
            results[num] = resp[0].exists
          } else {
            results[num] = false
          }
        } catch (e) {
          console.error('Ошибка при onWhatsApp для', num, e)
          results[num] = false
        }
      })
    )

    console.log(`[${new Date().toISOString()}] Результат /check:`, results)
    return res.json(results)
  })

  // --- СТАРТ СЕРВЕРА ---
  const PORT = process.env.PORT || 3000
  app.listen(PORT, () => console.log(`🚀 WS checker на порту ${PORT}`))
}

startSock()
