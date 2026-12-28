// Content script - runs on every page
// Handles the selection overlay and the Pixel chat UI

let isSelecting = false;
let startPos = { x: 0, y: 0 };
let currentPos = { x: 0, y: 0 };
let overlayCanvas = null;
let pixelUI = null;
let isDragging = false;
let dragOffset = { x: 0, y: 0 };
let uiPosition = { x: 0, y: 0 };
let messages = [];
let analysis = '';
let isThinking = false;
let isChatLoading = false;

// Listen for message from popup to start selection
window.addEventListener('message', (e) => {
  if (e.data?.type === 'PIXEL_START_SELECTION') {
    startSelection();
  }
});

// Also listen from background/extension context
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'PIXEL_START_SELECTION') startSelection();
});

function startSelection() {
  if (overlayCanvas) return;

  overlayCanvas = document.createElement('canvas');
  overlayCanvas.width = window.innerWidth;
  overlayCanvas.height = window.innerHeight;
  overlayCanvas.style.cssText = `
    position: fixed; top: 0; left: 0; z-index: 2147483647;
    cursor: crosshair; width: 100vw; height: 100vh;
  `;
  document.body.appendChild(overlayCanvas);
  drawOverlay();

  overlayCanvas.addEventListener('mousedown', onMouseDown);
  document.addEventListener('mousemove', onMouseMove);
  document.addEventListener('mouseup', onMouseUp);
  document.addEventListener('keydown', onKeyDown);
}

function drawOverlay() {
  if (!overlayCanvas) return;
  const ctx = overlayCanvas.getContext('2d');
  ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.fillRect(0, 0, overlayCanvas.width, overlayCanvas.height);

  if (isSelecting) {
    const x = Math.min(startPos.x, currentPos.x);
    const y = Math.min(startPos.y, currentPos.y);
    const w = Math.abs(currentPos.x - startPos.x);
    const h = Math.abs(currentPos.y - startPos.y);
    ctx.clearRect(x, y, w, h);
    ctx.strokeStyle = '#a855f7';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);

    // Size label
    ctx.fillStyle = '#a855f7';
    ctx.fillRect(x, y - 22, 80, 20);
    ctx.fillStyle = 'white';
    ctx.font = '11px monospace';
    ctx.fillText(`${Math.round(w)} × ${Math.round(h)}`, x + 5, y - 7);
  }
}

function onMouseDown(e) {
  isSelecting = true;
  startPos = { x: e.clientX, y: e.clientY };
  currentPos = { x: e.clientX, y: e.clientY };
}

function onMouseMove(e) {
  if (!isSelecting) return;
  currentPos = { x: e.clientX, y: e.clientY };
  drawOverlay();
}

function onMouseUp(e) {
  if (!isSelecting) return;
  isSelecting = false;

  const cropData = {
    x: Math.min(startPos.x, currentPos.x),
    y: Math.min(startPos.y, currentPos.y),
    width: Math.abs(currentPos.x - startPos.x),
    height: Math.abs(currentPos.y - startPos.y),
  };

  removeOverlay();

  if (cropData.width > 10 && cropData.height > 10) {
    captureAndAnalyze(cropData);
  }
}

function onKeyDown(e) {
  if (e.key === 'Escape') removeOverlay();
}

function removeOverlay() {
  if (overlayCanvas) {
    overlayCanvas.removeEventListener('mousedown', onMouseDown);
    document.removeEventListener('mousemove', onMouseMove);
    document.removeEventListener('mouseup', onMouseUp);
    document.removeEventListener('keydown', onKeyDown);
    overlayCanvas.remove();
    overlayCanvas = null;
  }
  isSelecting = false;
}

async function captureAndAnalyze(cropData) {
  showThinkingUI();

  // Ask background to capture the tab
  chrome.runtime.sendMessage({ type: 'CAPTURE_TAB', cropData }, async (response) => {
    if (!response?.success) {
      showErrorUI("Capture failed: " + (response?.error || 'Unknown error'));
      return;
    }

    // Now analyze with Gemini
    chrome.runtime.sendMessage({ type: 'ANALYZE_IMAGE', base64Image: response.base64 }, (res) => {
      if (!res?.success) {
        showErrorUI("Analysis failed: " + (res?.error || 'Unknown error'));
        return;
      }
      analysis = res.text;
      messages = [{ role: 'model', text: res.text }];
      showChatUI();
    });
  });
}

function showThinkingUI() {
  removePixelUI();
  pixelUI = document.createElement('div');
  pixelUI.id = 'pixel-extension-ui';
  pixelUI.innerHTML = `
    <div class="pixel-chat-box">
      <div class="pixel-header">
        <div class="pixel-header-left">
          <div class="pixel-dot"></div>
          <span>Pixel tell that:</span>
        </div>
      </div>
      <div class="pixel-body thinking">
        <div class="pixel-thinking-msg">
          <div class="pixel-bubble model">Analyzing your screenshot...</div>
        </div>
      </div>
    </div>
    <div class="pixel-avatar-btn thinking-anim">🤖</div>
  `;
  document.body.appendChild(pixelUI);
  setupDrag();
}

function showErrorUI(msg) {
  messages = [{ role: 'model', text: msg }];
  showChatUI();
}

function showChatUI() {
  removePixelUI();
  renderUI();
}

function renderUI() {
  removePixelUI();
  pixelUI = document.createElement('div');
  pixelUI.id = 'pixel-extension-ui';
  pixelUI.style.transform = `translate(${uiPosition.x}px, ${uiPosition.y}px)`;

  const messagesHTML = messages.map((msg, i) => `
    <div class="pixel-msg-row ${msg.role === 'user' ? 'user-row' : 'model-row'}">
      <div class="pixel-bubble ${msg.role}">${escapeHtml(msg.text)}</div>
    </div>
  `).join('');

  pixelUI.innerHTML = `
    <div class="pixel-chat-box">
      <div class="pixel-header">
        <div class="pixel-header-left">
          <div class="pixel-dot"></div>
          <span>Pixel tell that:</span>
        </div>
        <button class="pixel-close-btn" id="pixelCloseBtn">×</button>
      </div>
      <div class="pixel-body" id="pixelBody">
        ${messagesHTML}
        ${isChatLoading ? '<div class="pixel-msg-row model-row"><div class="pixel-bubble model pixel-loading">Pixel is thinking...</div></div>' : ''}
      </div>
      <div class="pixel-input-row">
        <input type="text" id="pixelInput" placeholder="Ask a follow-up..." />
        <button id="pixelSendBtn">→</button>
      </div>
    </div>
    <div class="pixel-avatar-btn" id="pixelAvatarBtn">🤖</div>
  `;

  document.body.appendChild(pixelUI);

  // Scroll to bottom
  const body = document.getElementById('pixelBody');
  if (body) body.scrollTop = body.scrollHeight;

  // Event listeners
  document.getElementById('pixelCloseBtn')?.addEventListener('click', removePixelUI);
  document.getElementById('pixelSendBtn')?.addEventListener('click', sendMessage);
  document.getElementById('pixelInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') sendMessage();
  });
  document.getElementById('pixelAvatarBtn')?.addEventListener('click', () => {
    startSelection();
    removePixelUI();
  });

  setupDrag();
}

async function sendMessage() {
  const input = document.getElementById('pixelInput');
  const text = input?.value?.trim();
  if (!text || isChatLoading) return;

  messages.push({ role: 'user', text });
  isChatLoading = true;
  renderUI();

  const history = messages.slice(0, -1);
  chrome.runtime.sendMessage({ type: 'CHAT_MESSAGE', history, message: text, analysis }, (res) => {
    isChatLoading = false;
    if (res?.success) {
      messages.push({ role: 'model', text: res.text });
    } else {
      messages.push({ role: 'model', text: "Sorry, something went wrong." });
    }
    renderUI();
  });
}

function setupDrag() {
  if (!pixelUI) return;
  const chatBox = pixelUI.querySelector('.pixel-chat-box');
  if (!chatBox) return;

  chatBox.addEventListener('mousedown', (e) => {
    if (e.target.closest('input, button, #pixelBody')) return;
    isDragging = true;
    dragOffset.x = e.clientX - uiPosition.x;
    dragOffset.y = e.clientY - uiPosition.y;
    e.preventDefault();
  });

  document.addEventListener('mousemove', (e) => {
    if (!isDragging) return;
    uiPosition.x = e.clientX - dragOffset.x;
    uiPosition.y = e.clientY - dragOffset.y;
    if (pixelUI) pixelUI.style.transform = `translate(${uiPosition.x}px, ${uiPosition.y}px)`;
  });

  document.addEventListener('mouseup', () => { isDragging = false; });
}

function removePixelUI() {
  if (pixelUI) { pixelUI.remove(); pixelUI = null; }
}

function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '<br>');
}
