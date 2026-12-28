// Background service worker

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {

  // Relay from popup → content script
  if (message.type === 'START_SELECTION') {
    chrome.tabs.sendMessage(message.tabId, { type: 'PIXEL_START_SELECTION' }, (res) => {
      if (chrome.runtime.lastError) {
        // Content script not ready, inject it first then retry
        chrome.scripting.executeScript({
          target: { tabId: message.tabId },
          files: ['content.js']
        }).then(() => {
          chrome.scripting.insertCSS({
            target: { tabId: message.tabId },
            files: ['content.css']
          }).then(() => {
            setTimeout(() => {
              chrome.tabs.sendMessage(message.tabId, { type: 'PIXEL_START_SELECTION' });
            }, 200);
          });
        });
      }
      sendResponse({ ok: true });
    });
    return true;
  }

  if (message.type === 'CAPTURE_TAB') {
    handleCapture(sender.tab.id, message.cropData, sendResponse);
    return true;
  }

  if (message.type === 'ANALYZE_IMAGE') {
    analyzeWithGemini(message.base64Image, sendResponse);
    return true;
  }

  if (message.type === 'CHAT_MESSAGE') {
    chatWithGemini(message.history, message.message, message.analysis, sendResponse);
    return true;
  }
});

async function handleCapture(tabId, cropData, sendResponse) {
  try {
    const dataUrl = await chrome.tabs.captureVisibleTab(null, { format: 'png' });
    const cropped = await cropImage(dataUrl, cropData);
    const base64 = cropped.split(',')[1];
    sendResponse({ success: true, base64 });
  } catch (err) {
    console.error('Capture error:', err);
    sendResponse({ success: false, error: err.message });
  }
}

async function cropImage(dataUrl, cropData) {
  const response = await fetch(dataUrl);
  const blob = await response.blob();
  const bitmap = await createImageBitmap(blob);

  // Scale factor between screen pixels and actual captured image pixels
  const scaleX = bitmap.width / cropData.screenWidth;
  const scaleY = bitmap.height / cropData.screenHeight;

  const scaledX = Math.round(cropData.x * scaleX);
  const scaledY = Math.round(cropData.y * scaleY);
  const scaledW = Math.round(cropData.width * scaleX);
  const scaledH = Math.round(cropData.height * scaleY);

  const canvas = new OffscreenCanvas(scaledW, scaledH);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, scaledX, scaledY, scaledW, scaledH, 0, 0, scaledW, scaledH);

  const outBlob = await canvas.convertToBlob({ type: 'image/png' });
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(outBlob);
  });
}

async function analyzeWithGemini(base64Image, sendResponse) {
  try {
    const { geminiApiKey } = await chrome.storage.local.get(['geminiApiKey']);
    if (!geminiApiKey) {
      sendResponse({ success: false, error: 'No API key set' });
      return;
    }

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${geminiApiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{
            parts: [
              { text: "You are Pixel, a helpful AI assistant. Analyze this screenshot and describe what you see in detail." },
              { inline_data: { mime_type: "image/png", data: base64Image } }
            ]
          }]
        })
      }
    );

    const data = await response.json();
    if (data.error) throw new Error(data.error.message);
    const text = data.candidates[0].content.parts[0].text;
    sendResponse({ success: true, text });
  } catch (err) {
    console.error('Gemini analyze error:', err);
    sendResponse({ success: false, error: err.message });
  }
}

async function chatWithGemini(history, message, analysis, sendResponse) {
  try {
    const { geminiApiKey } = await chrome.storage.local.get(['geminiApiKey']);
    if (!geminiApiKey) {
      sendResponse({ success: false, error: 'No API key set' });
      return;
    }

    const contents = [];
    for (const msg of history) {
      contents.push({ role: msg.role === 'model' ? 'model' : 'user', parts: [{ text: msg.text }] });
    }
    contents.push({ role: 'user', parts: [{ text: message }] });

    const systemInstruction = `You are Pixel, a helpful AI assistant. You already analyzed a screenshot and this was your finding: "${analysis}". Answer follow-up questions based on this context.`;

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${geminiApiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemInstruction }] },
          contents
        })
      }
    );

    const data = await response.json();
    if (data.error) throw new Error(data.error.message);
    const text = data.candidates[0].content.parts[0].text;
    sendResponse({ success: true, text });
  } catch (err) {
    console.error('Gemini chat error:', err);
    sendResponse({ success: false, error: err.message });
  }
}
