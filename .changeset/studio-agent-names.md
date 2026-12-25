---
"@expressots/studio-agent": patch
"@expressots/studio": patch
---

The Studio agent answers only when it is called by a name of this machine, the API client shows a redirect as the answer, and the coverage view reads only files of the coverage report.

- **Names.** Without a token, the agent answers to `localhost`, `127.0.0.1` and `[::1]`, on any port. If you call it by another name, such as one from your hosts file, add an origin with that name to `EXPRESSOTS_STUDIO_ALLOWED_ORIGINS` (`http://studio.test:3333`), or set `EXPRESSOTS_STUDIO_TOKEN`: then every name is answered. The name and the origin are looked at for every request. A refused one gets a `403` that says what to add, and the application logs that once for each name.
- **API client.** A redirect is shown with its status, headers and `Location`, and is not followed, as in a replay. To see where it leads, send a request to that address.
- **Coverage.** A source file is shown when the last coverage report lists it and it is inside the project folder, also after links are followed. Otherwise the view says which of the two is missing.
- The agent no longer serves the files of the Socket.IO client under `/socket.io/`. Studio brings its own.
