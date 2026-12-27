# 🤟 SignBridge — Sign Language Translator

A browser-based sign language translator by **Parth Kakkar**. It uses the webcam and MediaPipe hand tracking to detect hand signs in real time, converts them to text, builds a sentence, and speaks it aloud with the Web Speech API.

## Features
- Real-time hand landmark tracking (21 points) drawn over the camera feed
- Recognises ASL fingerspelling letters A, B, C, D, F, I, L, V, W, Y plus HELLO (open palm) and YES (thumbs up)
- Hold-to-confirm: hold a sign ~1 second to add it to the sentence
- Text-to-speech for the full sentence, optional auto-speak per letter
- Space, backspace and clear controls

## How to run
Camera access requires HTTPS or localhost. Open via GitHub Pages, or run a local server (`npx serve .`) and open the localhost URL. Internet is required for the MediaPipe model CDN.

## Tech stack
HTML, CSS, vanilla JavaScript, MediaPipe Hands, Web Speech API.

## Future scope (final-year roadmap)
- Train a CNN/LSTM model on a sign-language dataset for all 26 letters and common words
- Dynamic gestures (motion-based signs) using landmark sequences
- Hindi/ISL sign support
- User accounts with saved conversation history
