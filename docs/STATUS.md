# Sound Design · Current scope

Design sound effects from recipes and export variations for listening tests.

The source build uses a locally installed TypeScript compiler. Generated audio needs listening review. Desktop installation and physical playback are separate checks.

## Validation boundaries

Start with the [source instructions](../README.md) and the [example or implementation](../examples/air-shift.recipe.json). Compare the observed result with the expected behavior before relying on it.

Run `npm start` only after a successful build. The desktop crate and physical audio path require separate testing.

Run `python scripts/check-public-source.py` with Python 3.10 or later for an offline link and inventory check. It does not install dependencies, start a service or validate application behavior.

## Roadmap and limits

The status labels below come from source or project notes. A TODO records an idea without a delivery date or commitment.

- **Unverified** · The historical guide leaves physical listening and native installation unconfirmed. [Source](../START-HERE.txt)

## Test references

- [`tests/cli.test.mjs`](../tests/cli.test.mjs)
- [`tests/core.test.mjs`](../tests/core.test.mjs)
- [`tests/creative-studies.test.mjs`](../tests/creative-studies.test.mjs)

## Reporting results

Record the commit, operating system, tool versions, exact command and observed output. Distinguish source checks from interactive use, installation and release qualification. Mark checks that require unavailable inputs as unverified.
