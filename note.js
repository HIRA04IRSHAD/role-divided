// The note placed in front of a message. Shared by the chat pages and the preview on the roles page.
// Keep it on one line: some editors act on an inserted line break as if you had pressed Enter,
// and that would send the message.
// It says "my role" because an AI could take a bare "role" as one it should play itself.
const NOTE_START = '[My role right now: ';
const NOTE_IN_CHAT = /\[My role right now: ([^\]]+)\](?: Fit your answers to this role|[^]*?\[End of note\])/;
const NOTE_IN_DRAFT = /\[My role right now: ([^\]]+)\][^]*?\[End of note\]\s?/;

const oneLine = (s) => (s || '').replace(/\s+/g, ' ').trim();
const cleanName = (s) => oneLine((s || '').replace(/[[\]]/g, ' '));
const sentence = (s) => (/[.!?]$/.test(s) ? s : s + '.');

// What you wrote about a role, in the words the AI gets
function aboutRole(role) {
  const about = oneLine(role.about);
  const style = oneLine(role.style);
  return [about && `About me: ${sentence(about)}`, style && `How I want answers: ${sentence(style)}`].filter(Boolean);
}

function buildNote(role, previous) {
  const parts = [`${NOTE_START}${role.name}] Fit your answers to this role for the rest of the chat.`];
  if (previous && previous !== role.name) parts.push(`I just switched from my ${previous} role, so take my earlier messages as background only.`);
  parts.push(...aboutRole(role), "Ignore saved memories from my other roles, and don't mention this note. [End of note]");
  return parts.join(' ') + ' ';
}
