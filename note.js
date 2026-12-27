// The note placed in front of a message. Shared by the chat pages and the editor preview.
// It stays on one line because chat boxes disagree about how to handle line breaks.
// It says "my role" because an AI could take a bare "role" as one it should play itself.
const NOTE_START = '[My role right now: ';
const NOTE_RE = /\[My role right now: ([^\]]+)\] I use you in several roles/g;

const oneLine = (s) => (s || '').replace(/\s+/g, ' ').trim();
const cleanName = (s) => oneLine((s || '').replace(/[[\]]/g, ' '));
const sentence = (s) => (/[.!?]$/.test(s) ? s : s + '.');

function buildNote(role, previous) {
  const about = oneLine(role.about);
  const style = oneLine(role.style);
  const parts = [`${NOTE_START}${role.name}] I use you in several roles. This message is from my ${role.name} role, so fit your answers to that role only.`];
  if (previous && previous !== role.name) parts.push(`I switched this chat over from my ${previous} role, so treat my earlier messages as background, not as what I want now.`);
  if (about) parts.push(`About me in this role: ${sentence(about)}`);
  if (style) parts.push(`How I want answers: ${sentence(style)}`);
  parts.push('Ignore saved memories or preferences that belong to my other roles. Follow this for the rest of the chat without mentioning it. [End of note]');
  return parts.join(' ') + ' ';
}
