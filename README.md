# Role Divided

A browser extension for using AI in more than one role. Pick the role you're in, such as study, a hobby or a side project, and a short note tells the AI what that role needs. That helps keep answers for one role from getting mixed up with another.

It works on claude.ai, chatgpt.com and gemini.google.com, in Chrome, Edge and Brave. In apps such as Claude Code and Codex, you can use the same roles as skills.

## Install

1. Open `chrome://extensions` (or `edge://extensions`).
2. Turn on **Developer mode**, and leave it on.
3. Choose **Load unpacked** and select this `role-divided` folder.
4. Add your roles on the page that opens, then reload any AI tabs that were already open.

Keep the folder where it is. If you move or rename it, the browser treats it as a new extension and your roles are gone, so export them first.

## Use

- Pick your role with the button at the bottom right of the chat page.
- Start typing. A note about your role appears in front of your text, and you can change or delete it before you send.
- You get the note once in each chat, and again if you switch roles partway through.
- If you open a chat from another role, a message offers to switch you to it.
- If the AI drifts in a long chat, open the menu and choose **Remind the AI on next message**.
- To write without a note, choose **No role**.

Click the extension's toolbar icon to edit your roles. There you can also export them for another device, or choose to fade chats from other roles in the sidebar.

## Use a role in an app

The extension only runs on the websites above. In an app, use the role as a skill instead: a small file the app loads when you type its name.

1. Click the extension's toolbar icon and choose a role.
2. Open **Use this role in an app** and choose **Download skill**.
3. Add the file to your app. The steps for each app are on the same page.

From then on, type the role's name to switch to it:

| App | What to type |
|---|---|
| Claude Code, Claude app, Gemini app | `/civil-student` |
| Codex | `$civil-student` |
| ChatGPT desktop app | `@civil-student` |

- Type it again if the AI drifts in a long chat, or type another role's name to switch.
- You can ask something in the same message, such as `/civil-student What is a truss?`
- Your message shows only the command. What the AI reads is in the `SKILL.md` file you downloaded.
- If the app doesn't know the command yet, restart it.
- If you change a role, download it again and replace the old one.
- In the Claude app, skills need **Code execution and file creation** turned on under **Settings > Capabilities**.
- The ChatGPT phone app can't load these files. Make a project for each role there, and paste the text from **What the AI will see in a new chat** into its instructions.

## Good to know

- **Use it with your own account.** Role Divided is made for one person. It does not change what an AI service allows, including its rules on sharing a login.
- **You send every message.** The extension only puts its note in the message box. It never presses Send. It looks through the open chat only to find its own notes, and does not save your messages or the AI's replies.
- **There is no server.** Your browser saves your roles, and which role each chat is in (the chat's ID and the role's name). The note reaches the AI service as part of your message, under that service's rules, so leave out anything confidential. If you upload a role as a skill, that service keeps it until you delete it there.
- **Saved memory is separate.** The note asks the AI to ignore memories from your other roles, but it can't switch them off. For a cleaner split, also give each role its own project. In ChatGPT, set the project's memory to project-only. In Claude, turn off **Use account memory** on the project's page.
- **No role button on a chat page?** Reload the page. If that doesn't help, check on `chrome://extensions` that Role Divided and Developer mode are both on. If it is still missing, the site has probably changed, and the details to update are in the `SITES` block at the top of `content.js`.
- **If a site won't load or shows a warning,** turn Role Divided off while you sort it out.

Role Divided is an independent project. It is not affiliated with, endorsed by or sponsored by Anthropic, OpenAI or Google. Claude, ChatGPT and Gemini are trademarks of their owners.
