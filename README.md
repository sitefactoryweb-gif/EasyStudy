# EasyStudy — Chat Interface (Foundation)

A clean, ChatGPT-style study workspace. Upload messy notes and turn them into flashcards, quizzes and study plans.

## Interface

- Sidebar: **Home** (chat), **Flashcards**, **Mock Test**, **Study Plan**
- Flashcards: flip cards, Again/Hard/Good/Easy spaced-repetition ratings, Biology/Physics/History decks
- Mock Test: topic picker, timed questions, instant explanations and score
- Study Plan: enter subject + exam date to generate a day-by-day plan with checkable tasks
- Chat area with welcome screen and suggestion prompts
- Composer with **upload button**, text box, voice placeholder and **send button**
- Professional icons only (inline SVG, Lucide-style) — no emoji
- Logo shown once only, centred in the chat area
- Predictive Arc (Originkit) WebGL shader background behind the chat; suggestion cards and the composer are glass (backdrop blur)

## Run

```bash
cd studyforge
python3 -m http.server 8000
# open http://localhost:8000
```

## Structure

```
studyforge/
  index.html      # Layout: sidebar, chat, composer
  css/styles.css  # ChatGPT-style design system
  js/app.js       # Chat logic + MockAI (swap point for real API)
  js/predictive-arc.js  # Predictive Arc WebGL background (exact supplied shader/preset)
  js/features.js      # Flashcards (SRS), Mock Test (timed quiz), Study Plan views
```

## Try it

- Click a suggestion card, or type a topic (photosynthesis, Newton's laws, Modern India)
- Upload a `.txt` file — it is parsed in-browser and flashcards are generated for real
- Upload PDF/PPTX/MP3 — mock extraction in demo

## Next: Real AI

Replace `MockAI.generate()` in `js/app.js` with calls to OpenAI / Claude / Gemini via a small backend (to keep API keys secret). Add PDF parsing (pdf.js / PyMuPDF), slides (python-pptx) and audio transcription (Whisper) before sending text to the LLM. UI stays the same.
