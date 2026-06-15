import { askAI, translateAI, generateImage, generateTebakKata } from './ai.js';
import { getHistory, appendHistory, resetHistory } from './memory.js';
import { startTebak, getTebak, endTebak, checkJawaban } from './games.js';

const PREFIX = process.env.BOT_PREFIX || '!';
const BOT_NAME = process.env.BOT_NAME || 'MyBot';

const commands = {
  ping: {
    category: 'Umum',
    icon: '🏓',
    desc: 'Cek bot hidup atau tidak',
    run: async () => ({ text: `🏓 *Pong!*\n${BOT_NAME} aktif dan siap melayani.` }),
  },
  help: {
    category: 'Umum',
    icon: '📖',
    desc: 'Tampilkan daftar command',
    run: async () => ({ text: buildHelpMenu() }),
  },
  ai: {
    category: 'AI',
    icon: '🤖',
    desc: 'Tanya AI (dengan memory percakapan)',
    run: async (args, ctx) => {
      const prompt = args.join(' ').trim();
      if (!prompt) return { text: `📌 *Format:* ${PREFIX}ai <pertanyaan>` };
      try {
        const history = getHistory(ctx.chatId);
        const reply = await askAI(prompt, history);
        appendHistory(ctx.chatId, 'user', prompt);
        appendHistory(ctx.chatId, 'assistant', reply);
        return { text: reply };
      } catch (err) {
        return { text: `⚠️ *Error AI:* ${err.message}` };
      }
    },
  },
  reset: {
    category: 'AI',
    icon: '🧹',
    desc: 'Hapus memory percakapan di chat ini',
    run: async (_args, ctx) => {
      const had = resetHistory(ctx.chatId);
      return { text: had ? '🧹 Memory percakapan dihapus.' : 'ℹ️ Belum ada memory di chat ini.' };
    },
  },
  tl: {
    category: 'AI',
    icon: '🌐',
    desc: 'Translate teks. Format: !tl <bahasa> <teks>',
    run: async (args) => {
      if (args.length < 2) {
        return { text: `📌 *Format:* ${PREFIX}tl <bahasa> <teks>\n💡 *Contoh:* ${PREFIX}tl english halo apa kabar` };
      }
      const [lang, ...rest] = args;
      try {
        const reply = await translateAI(lang, rest.join(' '));
        return { text: `🌐 *Translate ke ${lang}:*\n${reply}` };
      } catch (err) {
        return { text: `⚠️ *Error:* ${err.message}` };
      }
    },
  },
  imagine: {
    category: 'AI',
    icon: '🎨',
    desc: 'Generate gambar pakai AI. Format: !imagine <deskripsi>',
    run: async (args) => {
      const prompt = args.join(' ').trim();
      if (!prompt) return { text: `📌 *Format:* ${PREFIX}imagine <deskripsi>\n💡 *Contoh:* ${PREFIX}imagine kucing pakai topi koboi` };
      try {
        const img = await generateImage(prompt);
        return {
          image: Buffer.from(img.base64, 'base64'),
          caption: `🎨 *Hasil generate:*\n_${prompt}_`,
        };
      } catch (err) {
        return { text: `⚠️ *Error:* ${err.message}` };
      }
    },
  },
  s: {
    category: 'Media',
    icon: '🖼️',
    desc: 'Convert gambar/video reply jadi sticker',
    run: async () => ({ text: '📌 Reply gambar/video, lalu kirim *!s* untuk dijadikan sticker.\nAtau kirim gambar dengan caption *!s*.' }),
  },
  sticker: {
    category: 'Media',
    icon: '🖼️',
    desc: 'Alias dari !s',
    run: async () => ({ text: '📌 Reply gambar/video, lalu kirim *!sticker* untuk dijadikan sticker.\nAtau kirim gambar dengan caption *!sticker*.' }),
  },
  tagall: {
    category: 'Grup',
    icon: '📢',
    desc: 'Tag semua member grup (admin only)',
    run: async (args, ctx) => {
      if (!ctx.isGroup) return { text: 'ℹ️ Command ini hanya untuk grup.' };
      if (!ctx.isAdmin) return { text: '🚫 Hanya admin yang bisa pakai *!tagall*.' };
      const peserta = ctx.participants.map((p) => p.id);
      const pesan = args.join(' ') || 'Halo semua!';
      const teks =
        `📢 *PENGUMUMAN*\n\n${pesan}\n\n` +
        peserta.map((id) => `• @${id.split('@')[0]}`).join('\n');
      return { text: teks, mentions: peserta };
    },
  },
  kick: {
    category: 'Grup',
    icon: '👢',
    desc: 'Keluarkan member (admin only). Format: reply pesan + !kick',
    run: async (_args, ctx) => {
      if (!ctx.isGroup) return { text: 'ℹ️ Command ini hanya untuk grup.' };
      if (!ctx.isAdmin) return { text: '🚫 Hanya admin yang bisa pakai *!kick*.' };
      const target = ctx.mentioned[0] || ctx.quotedSender;
      if (!target) return { text: '📌 *Format:* reply pesan target lalu ketik *!kick*, atau tag user.' };
      try {
        await ctx.sock.groupParticipantsUpdate(ctx.chatId, [target], 'remove');
        return { text: `👢 @${target.split('@')[0]} dikeluarkan.`, mentions: [target] };
      } catch (err) {
        return { text: `⚠️ Gagal kick: ${err.message}` };
      }
    },
  },
  add: {
    category: 'Grup',
    icon: '➕',
    desc: 'Tambah member ke grup. Format: !add 628xxx',
    run: async (args, ctx) => {
      if (!ctx.isGroup) return { text: 'ℹ️ Command ini hanya untuk grup.' };
      if (!ctx.isAdmin) return { text: '🚫 Hanya admin yang bisa pakai *!add*.' };
      if (!args[0]) return { text: `📌 *Format:* ${PREFIX}add 628xxxx` };
      const number = args[0].replace(/\D/g, '');
      const jid = `${number}@s.whatsapp.net`;
      try {
        await ctx.sock.groupParticipantsUpdate(ctx.chatId, [jid], 'add');
        return { text: `➕ ${number} ditambahkan.` };
      } catch (err) {
        return { text: `⚠️ Gagal add: ${err.message}` };
      }
    },
  },
  promote: {
    category: 'Grup',
    icon: '⬆️',
    desc: 'Jadikan member sebagai admin (reply target)',
    run: async (_args, ctx) => {
      if (!ctx.isGroup) return { text: 'ℹ️ Command ini hanya untuk grup.' };
      if (!ctx.isAdmin) return { text: '🚫 Hanya admin yang bisa pakai *!promote*.' };
      const target = ctx.mentioned[0] || ctx.quotedSender;
      if (!target) return { text: '📌 Reply pesan target atau tag user.' };
      try {
        await ctx.sock.groupParticipantsUpdate(ctx.chatId, [target], 'promote');
        return { text: `⬆️ @${target.split('@')[0]} sekarang admin.`, mentions: [target] };
      } catch (err) {
        return { text: `⚠️ Gagal promote: ${err.message}` };
      }
    },
  },
  demote: {
    category: 'Grup',
    icon: '⬇️',
    desc: 'Turunkan admin jadi member biasa (reply target)',
    run: async (_args, ctx) => {
      if (!ctx.isGroup) return { text: 'ℹ️ Command ini hanya untuk grup.' };
      if (!ctx.isAdmin) return { text: '🚫 Hanya admin yang bisa pakai *!demote*.' };
      const target = ctx.mentioned[0] || ctx.quotedSender;
      if (!target) return { text: '📌 Reply pesan target atau tag user.' };
      try {
        await ctx.sock.groupParticipantsUpdate(ctx.chatId, [target], 'demote');
        return { text: `⬇️ @${target.split('@')[0]} sekarang member biasa.`, mentions: [target] };
      } catch (err) {
        return { text: `⚠️ Gagal demote: ${err.message}` };
      }
    },
  },
  tebak: {
    category: 'Game',
    icon: '🎮',
    desc: 'Mulai game tebak kata',
    run: async (_args, ctx) => {
      if (getTebak(ctx.chatId)) {
        return { text: 'ℹ️ Masih ada game berjalan.\nKetik *!nyerah* untuk berhenti.' };
      }
      try {
        const game = await generateTebakKata();
        startTebak(ctx.chatId, game.jawaban, game.clue);
        const clueText = game.clue.split('|').map((c, i) => `${i + 1}. ${c.trim()}`).join('\n');
        return {
          text:
            `🎮 *TEBAK KATA*\n\n💡 *Petunjuk:*\n${clueText}\n\n` +
            `Ketik *${PREFIX}jawab <jawabanmu>* atau langsung ketik jawabannya.\n` +
            `Ketik *${PREFIX}nyerah* untuk menyerah.\n\n⏱️ Waktu: 5 menit`,
        };
      } catch (err) {
        return { text: `⚠️ Gagal mulai game: ${err.message}` };
      }
    },
  },
  jawab: {
    category: 'Game',
    icon: '✏️',
    desc: 'Jawab game tebak kata. Format: !jawab <jawaban>',
    run: async (args, ctx) => {
      const guess = args.join(' ').trim();
      if (!guess) return { text: `📌 *Format:* ${PREFIX}jawab <jawabanmu>` };
      const result = checkJawaban(ctx.chatId, guess);
      if (!result.active) return { text: 'ℹ️ Tidak ada game aktif. Mulai dengan *!tebak*.' };
      if (result.benar) return { text: `🎉 *Benar!* Jawabannya memang *${result.jawaban}*.` };
      return { text: `❌ Salah. Coba lagi atau ketik *${PREFIX}nyerah*.` };
    },
  },
  nyerah: {
    category: 'Game',
    icon: '🏳️',
    desc: 'Menyerah dari game tebak kata',
    run: async (_args, ctx) => {
      const game = endTebak(ctx.chatId);
      if (!game) return { text: 'ℹ️ Tidak ada game aktif.' };
      return { text: `🏳️ Yah menyerah. Jawabannya adalah *${game.jawaban}*.` };
    },
  },
};

function buildHelpMenu() {
  const groups = {};
  for (const [name, c] of Object.entries(commands)) {
    const cat = c.category || 'Lainnya';
    (groups[cat] ||= []).push({ name, ...c });
  }

  const lines = [];
  lines.push('╔═══════════════════════╗');
  lines.push(`   *${BOT_NAME.toUpperCase()} • MENU*`);
  lines.push('╚═══════════════════════╝');
  lines.push('');

  for (const [cat, cmds] of Object.entries(groups)) {
    lines.push(`╭─❒ *${cat}*`);
    for (const c of cmds) {
      lines.push(`│ ${c.icon || '•'}  *${PREFIX}${c.name}* — ${c.desc}`);
    }
    lines.push('╰────────────────');
    lines.push('');
  }

  lines.push('💡 *Tips:*');
  lines.push('• Chat private: langsung ngobrol tanpa prefix.');
  lines.push('• Kirim gambar: AI analisa otomatis.');
  lines.push('• Kirim voice note: AI dengar & balas.');
  lines.push(`• ${PREFIX}reset untuk hapus memory chat.`);

  return lines.join('\n');
}

export function parseCommand(text) {
  if (!text || !text.startsWith(PREFIX)) return null;
  const stripped = text.slice(PREFIX.length).trim();
  if (!stripped) return null;
  const [name, ...args] = stripped.split(/\s+/);
  return { name: name.toLowerCase(), args };
}

export function isStickerCommand(text) {
  const parsed = parseCommand(text);
  return parsed && (parsed.name === 's' || parsed.name === 'sticker');
}

export async function handleCommand(text, ctx) {
  const parsed = parseCommand(text);
  if (!parsed) return null;
  const cmd = commands[parsed.name];
  if (!cmd) return { text: `❌ Command *${parsed.name}* tidak dikenal.\nKetik *${PREFIX}help* untuk lihat daftar command.` };
  return cmd.run(parsed.args, ctx);
}
