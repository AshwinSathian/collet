# About Collet

Collet is a set of developer tools that run in your browser: formatters, decoders, converters, inspectors and engines such as jq and SQLite. Paste something on the home page and Collet names it and opens the right tool.

## Why it exists

In November 2025 watchTowr Labs reported that two popular online formatters had exposed more than 80,000 saved pastes, including cloud keys, private keys and passwords, at guessable URLs. Most tool sites still send what you paste to a server, or load scripts from other companies that could. Collet does neither, and lets you [check that](/docs/privacy).

## What it does differently

- **It reads what you paste.** A JWT, a timestamp, a certificate, a cron line, a HAR file: the home page says what it is and opens the matching tool.
- **Tools chain.** Send one tool's output to another, or build a [pipeline](/pipe) and share it as a link.
- **Real engines.** jq 1.8, SQLite, Prettier, brotli and zstd run as WebAssembly in a worker on the page.
- **Large inputs.** Work runs off the main thread, files can be opened instead of pasted, and big inputs wait for you to press Run.
- **Exact output.** JSON numbers keep their digits, conversions say what they dropped, and errors name the line and column.

## Limits

Collet's limits depend on your browser and device memory. The [limits page](/docs/limits) has measured figures. Chrome, Edge, Firefox and Safari from the last two years are supported; a tool that needs something newer says so.

## Who makes it

Collet is made by Ashwin Sathian, with code written with Claude. It is open source under the MIT licence; fonts and libraries keep their own licences, listed in the repository.
