You decide whether your repository stays in Blueprint Bin. Nobody needs to be asked.

## What is shown

- A guide that explains how your technique works, written in its own words.
- Links to the lines it describes, on GitHub, at a pinned revision.
- Your repository's name, stack and license.

A guide never reproduces your code. The lines it cites are displayed next to the guide only when your license is a permissive one, with the license named. With any other license, or none, the site shows only the link to GitHub.

Every prompt Blueprint Bin hands to an AI tells it to learn how the technique works and write its own implementation, and not to copy.

## Take it out

Any one of these files a removal.

- **Add the topic `blueprintbin-optout` to your repository.** Only maintainers can set topics, so that alone proves the request is yours. The next daily check picks it up.
- **Open a [Remove my repository]({{repo}}/issues/new?template=6-remove-my-repo.yml) issue.** Every guide page has a link that fills in the form. Open it from the account that owns the repository, or from a public member of the organisation that owns it, and the request is marked as verified.
- **Sign in with GitHub** on a guide to your repository and press the removal button. It checks the same two things and files the request, already verified.

A removal is a pull request that a maintainer merges. It deletes the guides to your repository, takes them out of packs, and adds the repository to a list that every part of the pipeline respects, so it is never picked up again.

## Fix it instead

If a guide gets your work wrong, [report a problem with the guide]({{repo}}/issues/new?template=3-guide-problem.yml), or open a pull request against it. Corrections from the people who wrote the code are the best kind.
