# Background looks

A background works when it matches the light already on the person: window light from the side, a warm lamp, an even studio glow. Pick the look whose light is closest to how they were lit, or plan to relight.

Keep it plain and a little out of focus. Busy shelves, readable book spines, logos, diplomas with names, and city views of a real, named building all draw the eye or say something untrue.

| Look | When it fits | Prompt for `generate_image` |
| --- | --- | --- |
| Modern office | general business, client updates | Interior of a modern private office, soft daylight from a large window on the left, neutral wall, a plant and a low shelf, shallow depth of field, no people, no text, photographic, eye level |
| Law library | legal topics, explainers | Quiet law office with dark wood bookshelves of leather-bound books slightly out of focus, warm lamp light from the right, no readable text, no people, photographic, eye level |
| City window | energetic, startup or tech topics | Office with floor-to-ceiling window over a generic city skyline at late afternoon, soft focus on the skyline, no landmarks, no text, no people, photographic, eye level |
| Studio gray | short social clips, captions on screen | Seamless mid-gray photography backdrop with a soft vignette and gentle top light, no objects, no text |
| Own room, blurred | when they like their room but it's messy | No generation: composite over a frame of their own video with `--bg-blur 14` |

Generate at the clip's own width and height (from `probe`) so nothing gets stretched. Show the picture and get a yes before compositing every piece onto it.
