# Make a motion from a prompt

**Animation → Library → Prompt** turns a sentence into a clip. Humanoit does not include a motion model. It sends the prompt to a provider running on this computer, which returns a GLB, and the clip is imported like any other file.

The panel appears only in the [local editor](local-setup.md). Hosted builds have no route to a provider.

## Try it

1. Start a provider. [humanoit-ardy](https://github.com/koblavi/humanoit-ardy) runs [NVIDIA ARDY](https://github.com/nv-tlabs/ardy). Its README covers the install, the model terms and the Llama access that ARDY’s text encoder needs. Humanoit never downloads any of it. To try the panel before you have that access, start it with `--samples`: it needs only Python, and answers the prompts below with saved clips.
2. Stop any editor that is already running, because a second `npm run dev` reuses it. Then run `npm run dev` and open **Animation → Library**. If the panel says **Start a motion provider**, choose **Check again**.
3. Type what the character does and press <kbd>Enter</kbd>. <kbd>Shift</kbd>+<kbd>Enter</kbd> starts a new line. **Seconds** is the length of each action.
4. The clip plays and joins the library under its prompt. If you open another page or preview in the meantime, it only joins the library. Press **Make** again for another take. <kbd>Esc</kbd> ends the preview. Clips last until you reload the page.

Providers listen on port 5880. Set `HUMANOIT_MOTION_PORT` before starting the editor to use another one.

## Prompts to test with

Results vary from take to take. These counts are from 16 takes each with humanoit-ardy at 4 seconds an action. A script checked every action from the joint positions.

| Prompt | Takes that passed | What to look for |
| --- | --- | --- |
| `waves hello` | 16 | One action. |
| `walks forward, then sits down on a chair, then stands up` | 16 | A sequence that holds together. |
| `waves hello, then does a salsa dance, then jumps up` | 13 | Three unrelated actions. The jump went missing in 3 takes. |
| `walks forward, then jumps up, then waves hello` | 10 | **A step dropped in some takes.** The jump went missing in 6. |
| `waves hello, then dances happily, then jumps up` | 0 | **A step dropped in every take.** The character stands almost still instead of dancing. Naming the dance, as above, brings it back. |

Walking clips travel, so the character can leave the view.

## Write a provider

A provider is an HTTP server on `127.0.0.1` with two calls:

| Call | Answer |
| --- | --- |
| `GET /status` | `{"ready": true, "error": null}`. Send `ready: false` while loading, and one sentence in `error` if loading failed. Answer within five seconds, even while making a motion. |
| `POST /motions` with `{"prompt": "waves hello", "seconds": 4}` | The GLB. `seconds` is the length of each action, from 1 to 10. |

For a failure, answer with an error status and `{"error": "One sentence for the user."}`. Splitting a prompt into actions is up to the provider. The editor sends the text as typed, up to 2,000 characters, and waits up to three minutes. If it gives up or the page closes, the connection closes.

The GLB needs one skeleton and one animation, with everything inside the file. A mesh is optional.

- Use SOMA, MetaHuman or Mixamo joint names, including the toe joints.
- Make the rest pose a standing T-pose or A-pose with Y up, facing +Z. Otherwise the character can walk backwards, or its [planted feet](../src/motion/foot-place.js) can slide. The editor reads this pose from the joints’ own transforms, not from a skin.
- Start the keys at 0 and put the travel on the hips. Any scale and frame rate work.

The editor’s own server passes on only these two calls, and only from its own page. See [the proxy](../services/motion-prompt.mjs).
