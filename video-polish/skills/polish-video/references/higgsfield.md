# Higgsfield notes

What the Higgsfield connector offers for this skill, as published in December 2026. Tool names can change: if one named here isn't listed, use `models_explore` and `apps_search` to find its replacement, and say what you used.

## Connecting

- Server: `https://mcp.higgsfield.ai/mcp` (this plugin's `.mcp.json` declares it). It signs in with the person's Higgsfield account in their browser. No API key.
- Higgsfield's free plan has no monthly credits, so paid steps need a plan or credits the person buys themselves. Never buy, upgrade or start a trial for them, and never call `confirm_billing_purchase`.
- Higgsfield also sells a separate pay-as-you-go developer API (api.higgsfield.ai, billed per second in dollars, with its own key). This skill doesn't use it. If the person ever wants it, the key goes in their own settings, never in chat.

## Tools this skill uses

| Step | Tool | Notes |
| --- | --- | --- |
| Credits left | `balance` | Free. Check before asking for a yes. |
| Upload a piece | `media_upload` then a `PUT` of the file to the returned URL with curl, then `media_confirm` | Upload one piece at a time. Keep each `media_id`. |
| Background cut-out | `remove_background` with `media_id` and `media_type: video` | Segmentation, not generation, so the face stays the person's own. Output is a cut-out to composite locally. |
| Relight | not a named connector tool as of Dec 2026. Search `models_explore` (`action: search`, `query: relight`) and `apps_search` (`query: relight`), then run it with `apps_invoke` or `generate_video` as its schema says | Higgsfield's Video Relight app was listed at 135 credits per 15-second clip. Relight regenerates the frames: compare the face with the original. |
| Upscale | `upscale_video` | Use only below 1080p. |
| Outfit swap | `generate_video` with model `hf_mult_replace_object` and a reference image of the outfit | Generative. Five-second test first. Often looks fake on a talking head. |
| Background picture | `generate_image` | Only when they didn't give their own photo. |
| Wait for a job | `jobs_wait` or `job_status` | Download results with curl from the URLs in the job result. |
| Cost check | add `get_cost: true` to the call's params | Charges nothing. Do this before every paid call. |

Most Higgsfield video tools take at most 15 seconds of source video per call, so split first. `reframe` can change the aspect ratio (for example 16:9 to 9:16 for Shorts) if they ask; it also costs credits.

## Not in Higgsfield

- **Voice cleanup.** Higgsfield's audio tools make speech, clone voices and dub; none cleans up a recording. The free `audio` step does this here. If a recording is very noisy, these do better and are worth suggesting, but each needs the person's own account: Adobe Podcast Enhance Speech (web, free tier, no API), Auphonic (has an API and a small free monthly allowance), ElevenLabs Voice Isolator (API, paid).
- **Color and exposure.** The free `light` step does this at no cost.

## Rough costs for planning

Live costs come from `get_cost`; these are only for a first estimate, from Higgsfield's own pages in December 2026.

- Video Relight app: 135 credits per 15 seconds (Higgsfield quoted $6.75). A 2-minute video is 8 pieces, about 1,080 credits.
- Plans: Starter $19 a month for 270 credits; Plus $59 a month for 1,200 credits; Ultra from $129 a month for 3,000 credits. Annual billing is cheaper.
- Background removal and upscale costs weren't published; check with `get_cost`.
