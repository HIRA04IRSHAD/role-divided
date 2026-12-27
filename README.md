# Role Divided

A browser extension for using AI in more than one role. Tell Claude, ChatGPT or Gemini whether you're studying, working or on a side project, and get answers that fit that role.

## Install (Chrome, Edge, Brave)

1. Open `chrome://extensions` (or `edge://extensions`).
2. Turn on **Developer mode**.
3. Choose **Load unpacked** and select this `role-divided` folder.
4. Add your roles on the page that opens, then reload any AI tabs that were already open.

## Use

- Pick your role at the bottom right of the chat page.
- A note about that role is added in front of your first message in a chat, and again if you switch roles in the middle of a chat.
- If the AI drifts in a long chat, open the menu and choose **Remind the AI on next message**.
- To use the same roles on your other devices, use **Export** and **Import** on the roles page.

## Good to know

- **Use it with your own account.** Role Divided is made for one person. It does not change what an AI service allows, including its rules on sharing a login.
- **You send every message.** The extension only adds text to the message box. It never presses Send, copies replies or collects chats.
- **Your data stays with you.** Roles and chat labels are saved in your browser, and there is no server. A role's note reaches the AI service as part of your message.
- **Saved memory belongs to the whole account.** The note asks the AI to ignore memories from your other roles. Turning memory off in the AI's settings is more reliable.
- **Sites change.** If a redesign breaks something, update the `SITES` block at the top of `content.js`.

Role Divided is an independent project. It is not affiliated with or endorsed by Anthropic, OpenAI or Google. Claude, ChatGPT and Gemini are trademarks of their owners.
