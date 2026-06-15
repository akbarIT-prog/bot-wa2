import 'dotenv/config';
import {
  default as makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  downloadMediaMessage,
} from '@whiskeysockets/baileys';
import qrcode from 'qrcode-terminal';
import pino from 'pino';
import { Sticker, StickerTypes } from 'wa-sticker-formatter';
import { handleCommand, parseCommand, isStickerCommand } from './commands.js';
import { askAI, askAIVision, askAIAudio } from './ai.js';
import { getHistory, appendHistory } from './memory.js';
import { getTebak, checkJawaban } from './games.js';

const logger = pino({ level: 'silent' });
const PREFIX = process.env.BOT_PREFIX || '!';
const BOT_NAME = process.env.BOT_NAME || 'MyBot';

let reconnectAttempts = 0;
const MAX_RECONNECT = 10;

function isGroup(jid) {
  return jid?.endsWith('@g.us');
}

function extractText(message) {
  return (
    message.conversation ||
    message.extendedTextMessage?.text ||
    message.imageMessage?.caption ||
    message.videoMessage?.caption ||
    ''
  );
}

function getQuotedMessage(msg) {
  const ctx = msg.message?.extendedTextMessage?.contextInfo;
  if (!ctx?.quotedMessage) return null;
  return {
    message: ctx.quotedMessage,
    sender: ctx.participant,
    key: {
      remoteJid: msg.key.remoteJid,
      id: ctx.stanzaId,
      participant: ctx.participant,
      fromMe: false,
    },
  };
}

async function buildStickerFromMedia(mediaMsg, msg) {
  const buffer = await downloadMediaMessage(
    { ...msg, message: { imageMessage: mediaMsg.imageMessage, videoMessage: mediaMsg.videoMessage } },
    'buffer',
    {}
  );
  const sticker = new Sticker(buffer, {
    pack: BOT_NAME,
    author: 'BotWA',
    type: StickerTypes.FULL,
    quality: 70,
  });
  return sticker.toBuffer();
}

async function sendReply(sock, jid, reply, quoted) {
  if (!reply) return;
  if (reply.image) {
    await sock.sendMessage(
      jid,
      { image: reply.image, caption: reply.caption, mentions: reply.mentions },
      { quoted }
    );
  } else if (reply.text) {
    await sock.sendMessage(jid, { text: reply.text, mentions: reply.mentions }, { quoted });
  }
}

async function startBot() {
  const { state, saveCreds } = await useMultiFileAuthState('auth_info');
  const { version, isLatest } = await fetchLatestBaileysVersion();
  console.log(`Pakai WA versi ${version.join('.')} (latest: ${isLatest})`);

  const sock = makeWASocket({
    version,
    auth: state,
    logger,
    printQRInTerminal: false,
    browser: ['BotWA', 'Chrome', '1.0.0'],
    syncFullHistory: false,
    markOnlineOnConnect: false,
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      console.log('\nScan QR berikut pakai WhatsApp di HP (Linked Devices):\n');
      qrcode.generate(qr, { small: true });
    }

    if (connection === 'connecting') console.log('Menyambung ke WhatsApp...');

    if (connection === 'open') {
      console.log('Bot terhubung ke WhatsApp.');
      reconnectAttempts = 0;
    }

    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      const reasonName =
        Object.entries(DisconnectReason).find(([, v]) => v === code)?.[0] || 'unknown';
      console.log(`Disconnect: code=${code} (${reasonName})`);

      if (code === DisconnectReason.loggedOut) {
        console.log('Sesi sudah logout. Hapus folder auth_info dan jalanin ulang.');
        return;
      }

      reconnectAttempts++;
      if (reconnectAttempts > MAX_RECONNECT) {
        console.log(`Sudah ${MAX_RECONNECT}x gagal reconnect. Berhenti.`);
        return;
      }

      const delay = Math.min(1000 * reconnectAttempts, 10000);
      console.log(`Reconnect ${reconnectAttempts}/${MAX_RECONNECT} dalam ${delay}ms...`);
      setTimeout(() => startBot(), delay);
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;

    for (const msg of messages) {
      if (!msg.message || msg.key.fromMe) continue;

      const from = msg.key.remoteJid;
      const inGroup = isGroup(from);
      const text = extractText(msg.message);
      const imageMsg = msg.message.imageMessage;
      const audioMsg = msg.message.audioMessage;
      const quoted = getQuotedMessage(msg);
      const ctxInfo =
        msg.message.extendedTextMessage?.contextInfo ||
        msg.message.imageMessage?.contextInfo ||
        {};
      const mentioned = ctxInfo.mentionedJid || [];

      console.log(
        `[${from}] ${text}${imageMsg ? ' [+image]' : ''}${audioMsg ? ' [+audio]' : ''}`
      );

      let groupCtx = { isGroup: inGroup, isAdmin: false, participants: [] };
      if (inGroup) {
        try {
          const meta = await sock.groupMetadata(from);
          const sender = msg.key.participant;
          const senderInfo = meta.participants.find((p) => p.id === sender);
          groupCtx = {
            isGroup: true,
            isAdmin: ['admin', 'superadmin'].includes(senderInfo?.admin),
            participants: meta.participants,
          };
        } catch (e) {
          console.error('Gagal ambil group metadata:', e.message);
        }
      }

      const ctx = {
        sock,
        chatId: from,
        sender: msg.key.participant || from,
        ...groupCtx,
        mentioned,
        quotedSender: quoted?.sender,
        quotedMessage: quoted?.message,
      };

      try {
        if (isStickerCommand(text)) {
          const mediaSource =
            imageMsg
              ? { imageMessage: imageMsg }
              : quoted?.message?.imageMessage
                ? { imageMessage: quoted.message.imageMessage }
                : quoted?.message?.videoMessage
                  ? { videoMessage: quoted.message.videoMessage }
                  : null;
          if (!mediaSource) {
            await sock.sendMessage(
              from,
              { text: '📌 Reply gambar/video dengan *!s* atau kirim gambar dengan caption *!s*.' },
              { quoted: msg }
            );
            continue;
          }
          await sock.sendPresenceUpdate('composing', from);
          const stickerMsg = quoted ? { ...msg, message: quoted.message, key: quoted.key } : msg;
          const stickerBuf = await buildStickerFromMedia(mediaSource, stickerMsg);
          await sock.sendMessage(from, { sticker: stickerBuf }, { quoted: msg });
          continue;
        }

        if (audioMsg && !inGroup) {
          await sock.sendPresenceUpdate('composing', from);
          const buffer = await downloadMediaMessage(msg, 'buffer', {});
          const reply = await askAIAudio(
            buffer.toString('base64'),
            audioMsg.mimetype || 'audio/ogg'
          );
          await sock.sendMessage(from, { text: reply }, { quoted: msg });
          continue;
        }

        if (imageMsg && !parseCommand(text) && !inGroup) {
          await sock.sendPresenceUpdate('composing', from);
          const buffer = await downloadMediaMessage(msg, 'buffer', {});
          const reply = await askAIVision(
            imageMsg.caption || '',
            buffer.toString('base64'),
            imageMsg.mimetype || 'image/jpeg'
          );
          await sock.sendMessage(from, { text: reply }, { quoted: msg });
          continue;
        }

        if (parseCommand(text)) {
          const reply = await handleCommand(text, ctx);
          await sendReply(sock, from, reply, msg);
          continue;
        }

        if (text.trim() && getTebak(from)) {
          const result = checkJawaban(from, text);
          if (result.active && result.benar) {
            await sock.sendMessage(
              from,
              { text: `🎉 *Benar!* Jawabannya memang *${result.jawaban}*.` },
              { quoted: msg }
            );
            continue;
          }
        }

        if (!inGroup && text.trim()) {
          await sock.sendPresenceUpdate('composing', from);
          const history = getHistory(from);
          const reply = await askAI(text, history);
          appendHistory(from, 'user', text);
          appendHistory(from, 'assistant', reply);
          await sock.sendMessage(from, { text: reply }, { quoted: msg });
        }
      } catch (err) {
        console.error('Handler error:', err);
        await sock.sendMessage(from, { text: `⚠️ Error: ${err.message}` }, { quoted: msg });
      }
    }
  });
}

startBot().catch((err) => {
  console.error('Gagal start bot:', err);
  process.exit(1);
});
