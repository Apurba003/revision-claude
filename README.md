# YaadSheet

Banking exam notes from a YouTube class, a topic or pasted text: diagrams, memory tricks, solved examples, quiz, doubt chat and PDF export. A static site with no server and no build step.

## Use it

1. Open the site and press **API key**.
2. Paste your own Gemini key from <https://aistudio.google.com/apikey>, press **Test key**, then **Save**.
3. Paste a public YouTube link and press **Make my notes**.
4. Press **Save as PDF**, then choose "Save as PDF" in the print window.

The key is stored only in your browser. **Never commit an API key to this repository.**

## Limits

Google's API limits apply. On the free tier, YouTube input is capped at 8 hours of video per day, and only public videos work. Notes are saved in the browser; use **My notes > Download backup**.

## Develop

```sh
python3 -m http.server 8000
node --test tests/
```
