const apiKeyInput = document.getElementById('apiKeyInput');
const saveBtn = document.getElementById('saveBtn');
const savedBadge = document.getElementById('savedBadge');
const captureBtn = document.getElementById('captureBtn');
const noKeyWarning = document.getElementById('noKeyWarning');

// Load saved API key on open
chrome.storage.local.get(['geminiApiKey'], (result) => {
  if (result.geminiApiKey) {
    apiKeyInput.value = result.geminiApiKey;
  }
});

// Save API key
saveBtn.addEventListener('click', () => {
  const key = apiKeyInput.value.trim();
  if (!key) return;
  chrome.storage.local.set({ geminiApiKey: key }, () => {
    savedBadge.classList.add('show');
    noKeyWarning.classList.remove('show');
    setTimeout(() => savedBadge.classList.remove('show'), 2000);
  });
});

// Capture button
captureBtn.addEventListener('click', async () => {
  const result = await chrome.storage.local.get(['geminiApiKey']);
  if (!result.geminiApiKey) {
    noKeyWarning.classList.add('show');
    return;
  }

  // Get active tab and send message to content script
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  // Use background to relay the message (more reliable than direct messaging)
  chrome.runtime.sendMessage({ type: 'START_SELECTION', tabId: tab.id }, () => {
    window.close();
  });
});
