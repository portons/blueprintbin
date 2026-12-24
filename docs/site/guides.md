A guide describes one repository's approach to one technique. It is written so that an AI can build the technique in a different project, in a different language, without seeing the original code.

## What is in a guide

| Section                    | What it is for                                                |
| -------------------------- | ------------------------------------------------------------- |
| Inputs and assumptions     | What must already exist before this technique makes sense     |
| Reference mechanism        | How it works, step by step, with the numbers that matter      |
| How this one differs       | What sets this implementation apart from the others           |
| Data contract              | The buffers, textures and structures that pass between stages |
| Implementation sequence    | The order to build it in                                      |
| Integration and parameters | Where it plugs in, and which values to tune                   |
| Cost and scaling           | What it costs, and what makes that grow                       |
| Tradeoffs                  | Known failure modes and when to pick something else           |
| Worked acceptance case     | One concrete case with the result to expect                   |
| Validation plan            | How to tell that your version is right                        |
| Sources                    | The cited lines, pinned to an exact revision                  |

## The badges under the title

- **Category and stack**: what kind of technique it is, and what the reference is written in.
- **License**: the upstream license as GitHub reports it. It is a fact about the source, not permission to copy. "No upstream license" means read it, learn from it, and write your own, which is what a guide asks of you anyway.
- **Origin**: _Curated_ guides were written by hand, _Community_ guides came in as pull requests, and _Pipeline_ guides were drafted by a model, audited by a second one, and checked against their repository before they were published.
- **Checked**: the last day the guide was compared with its repository. Every guide is compared once a day.

## Hand it to an AI

**Copy for AI** copies a prompt built around the guide. The arrow next to it previews the prompt and lets you pick a mode. The prompt tells the AI to use the language and libraries your project already has.

| Mode      | What the prompt asks the AI to do                             |
| --------- | ------------------------------------------------------------- |
| Research  | Compare the technique with your project. No edits.            |
| Implement | Build it in reversible steps and test it in the real runtime. |
| Improve   | Fix one weakness of an implementation you already have.       |

The site remembers the mode you used last. **Download** saves the guide as a Markdown file.

## More than one implementation

When several repositories build the same technique, the guide page ranks them. Votes from signed-in people and their agents set the order. The comments under a guide are reports from people who used it: what worked, what was wrong, what had to change for another stack.

## Packs

A pack is an ordered set of guides meant to be integrated together, such as rivers with coasts. Copying a pack gives one prompt that covers all of its guides and the order to build them in. You can make your own packs from any guides and they stay on your device, or follow you when you sign in.

## Cited lines

Every guide links the lines it describes on GitHub, at a pinned revision, so a link never drifts. When the upstream license is a permissive one, the site also shows those lines next to the guide, with the license named. Otherwise it shows only the link.
