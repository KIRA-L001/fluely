# Requirements

- Node.js 18+
- npm
- Git

For Gemini\Groq:

- Gemini\Groq API Key

For Ollama:

- Ollama installed
- A downloaded model

---

# Installation

Clone the repository.

```bash
git clone <repository-url>
cd <project-folder>
```

Install dependencies.

```bash
npm install
```

# Environment Variables

Create a `.env` file.

## Gemini

```env
GEMINI_API_KEY=your_api_key
GROQ_API_KEY=your_api_key
```

---

## Ollama

```env
USE_OLLAMA=true
OLLAMA_URL=http://localhost:11434
OLLAMA_MODEL=llama3.2
```

---

# Running

Development

```bash
npm start
```

This will

- Start Vite
- Launch Electron
- Enable hot reload

---

# Keyboard Shortcuts

| Shortcut | Action |
|-----------|--------|
| Ctrl/Cmd + H | Capture Screenshot |
| Ctrl/Cmd + B | Toggle Window |
| Ctrl/Cmd + Enter | Send Prompt |
| Ctrl/Cmd + Arrow Keys | Move Window |

---