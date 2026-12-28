# Pixel AI - Chrome Extension

Screenshot any area of your screen and get instant AI analysis — no backend needed!

## Setup Instructions

### 1. Load the Extension in Chrome
1. Open Chrome and go to `chrome://extensions/`
2. Enable **Developer Mode** (toggle in top right)
3. Click **"Load unpacked"**
4. Select this `pixel-extension` folder
5. The Pixel icon will appear in your Chrome toolbar ✅

### 2. Add Your Gemini API Key
1. Click the Pixel icon in the toolbar
2. Enter your Gemini API key (get one free at https://aistudio.google.com/app/apikey)
3. Click **Save**

### 3. Use Pixel
1. Click the Pixel icon in the toolbar
2. Click **"Capture & Analyze Screen"**
3. Draw a selection box over any area on the page
4. Pixel will analyze it and show results in the chat bubble
5. Ask follow-up questions in the chat!

## How It Works
- Uses `chrome.tabs.captureVisibleTab` to capture the screen (no permission popup!)
- Calls Gemini 2.0 Flash directly from the extension
- Your API key is stored locally in Chrome storage — never sent anywhere else

## File Structure
```
pixel-extension/
├── manifest.json      # Extension config
├── popup.html         # Toolbar popup UI
├── popup.js           # Popup logic
├── background.js      # Tab capture + Gemini API calls
├── content.js         # Selection overlay + chat UI injected into pages
├── content.css        # Styles for injected UI
└── README.md
```
