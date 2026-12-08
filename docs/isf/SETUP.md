# Setup: connecting the ISF module to the project

This `isf/` folder has its own `CLAUDE.md`. Claude Code loads a subfolder's `CLAUDE.md` only when it works with files inside that folder. ISF code will live elsewhere in the project, so the project's **root `CLAUDE.md`** needs a short pointer for Claude to know the module exists.

## Step 1: place the folder

Put this `isf/` folder anywhere in the project, for example `docs/isf/`. All links inside it are relative, so they keep working wherever it goes.

## Step 2: add this section to the root CLAUDE.md

Copy the block below into the project's root `CLAUDE.md`, and change the path if you placed the folder somewhere other than `docs/isf/`.

```markdown
## ISF module (Investigator Site File)

Part of this system is an ISF module, built on the CDISC ISF Reference Model v1.0. All ISF requirements, design decisions and reference documents live in `docs/isf/`.
Before planning or writing any ISF-related code, read `docs/isf/CLAUDE.md` first.
```

Write the path in backticks as shown, not as `@docs/isf/CLAUDE.md`. An `@` import would load the ISF file in every session, even when you aren't working on ISF.

## Step 3: done

You can delete this SETUP.md once the pointer has been added.
