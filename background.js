const openEditor = () => chrome.runtime.openOptionsPage();
chrome.action.onClicked.addListener(openEditor);
chrome.runtime.onMessage.addListener((msg) => { if (msg === 'edit-roles') openEditor(); });
chrome.runtime.onInstalled.addListener(({ reason }) => { if (reason === 'install') openEditor(); });
