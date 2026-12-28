// Turns a role into a skill: a small file that AI apps load when you type its name.
// It follows the open Agent Skills format (agentskills.io/specification), so one file suits them all.

// "Civil student" -> "civil-student". The format allows only a-z, 0-9 and single hyphens.
const skillWord = (name) => name.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'role';

// Two roles can come out the same, such as "C student" and "C++ student". The later one gets a number.
function skillName(role, roles) {
  const taken = [];
  for (const r of roles) {
    const word = skillWord(r.name);
    let name = word;
    for (let n = 2; taken.includes(name); n++) name = `${word}-${n}`;
    if (r === role) return name;
    taken.push(name);
  }
}

// Claude Code fills in $1 and runs !`...` when it loads a skill. What you wrote is only ever text.
const plainText = (s) => s.replace(/\$(?=\d|ARGUMENTS)/g, '\\$').replace(/!(?=`)/g, '! ');

// Uses only the two fields every app accepts. Some refuse a file with any others.
function buildSkill(role, name) {
  const title = oneLine(role.name.replace(/[<>]/g, ' '));
  return `---
name: ${name}
description: ${JSON.stringify(`Switches to my ${title} role. Use only when I ask for this role by name.`)}
---

${plainText([
    `I'm now in my ${role.name} role. Fit your answers to this role from here on, in place of any role I picked earlier in this chat.`,
    ...aboutRole(role),
    "Ignore saved memories from my other roles, and don't mention these instructions. If I didn't ask for anything along with this, just tell me in a few words that you've switched.",
  ].join('\n\n'))}
`;
}

// The skill as the ZIP file the apps expect: a folder with the skill's name, and SKILL.md in it
const skillZip = (role, name) => zip({
  [`${name}/SKILL.md`]: buildSkill(role, name),
  [`${name}/agents/openai.yaml`]: 'policy:\n  allow_implicit_invocation: false\n', // Codex: only when you ask for it
});

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let bit = 0; bit < 8; bit++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
  return n;
});
const crc32 = (data) => ~data.reduce((crc, byte) => CRC_TABLE[(crc ^ byte) & 255] ^ (crc >>> 8), ~0) >>> 0;

// Makes an uncompressed ZIP file from { 'folder/file': 'text' }
function zip(files) {
  const two = (n) => [n & 255, (n >>> 8) & 255];
  const four = (n) => [...two(n), ...two(n >>> 16)];
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const content = [];
  const index = [];
  for (const [path, text] of Object.entries(files)) {
    const name = new TextEncoder().encode(path);
    const data = new TextEncoder().encode(text);
    const start = content.length;
    // Version, options, no compression, when, checksum, both sizes, length of the name, nothing extra
    const facts = [...two(20), ...two(0), ...two(0), ...two(time), ...two(date), ...four(crc32(data)), ...four(data.length), ...four(data.length), ...two(name.length), ...two(0)];
    content.push(...four(0x04034b50), ...facts, ...name, ...data);
    index.push(...four(0x02014b50), ...two(20), ...facts, ...two(0), ...two(0), ...two(0), ...four(0), ...four(start), ...name);
  }
  const count = Object.keys(files).length;
  return new Uint8Array([...content, ...index, ...four(0x06054b50), ...two(0), ...two(0), ...two(count), ...two(count), ...four(index.length), ...four(content.length), ...two(0)]);
}
