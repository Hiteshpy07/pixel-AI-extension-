// Background service worker
// Listens for messages from content script to capture tab and call Gemini

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'CAPTURE_TAB') {
    handleCapture(sender.tab.id, message.cropData, sendResponse);
    return true; // keep channel open for async response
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
    // Capture the visible tab - this is the key Chrome Extension API!
    const dataUrl = await chrome.tabs.captureVisibleTab(null, { format: 'png' });

    // Crop the image
    const cropped = await cropImage(dataUrl, cropData);
    const base64 = cropped.split(',')[1];

    sendResponse({ success: true, base64 });
  } catch (err) {
    console.error('Capture error:', err);
    sendResponse({ success: false, error: err.message });
  }
}

// Crop using OffscreenCanvas (available in service workers in Chrome 109+)
async function cropImage(dataUrl, cropData) {
  const response = await fetch(dataUrl);
  const blob = await response.blob();
  const bitmap = await createImageBitmap(blob);

  const canvas = new OffscreenCanvas(cropData.width, cropData.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, cropData.x, cropData.y, cropData.width, cropData.height, 0, 0, cropData.width, cropData.height);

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

    // Build conversation history in Gemini format
    const contents = [];

    // Add history
    for (const msg of history) {
      contents.push({
        role: msg.role === 'model' ? 'model' : 'user',
        parts: [{ text: msg.text }]
      });
    }

    // Add current message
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
