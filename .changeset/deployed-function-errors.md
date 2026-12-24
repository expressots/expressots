---
"@expressots/adapter-express": patch
---

A function deployed without `NODE_ENV`, such as an AWS Lambda function that runs a server of its own, answers an error with a problem document (`application/problem+json`) when the application registered no error handler. An `AppError` keeps its status and message, any other error is a 500 with a fixed `detail`, and the log has the rest. It holds for `micro()` and for an application class. An application class that is started with `listen()` instead of `bootstrap()` answers the same with `NODE_ENV=production`. An application with an error handler, any other with `NODE_ENV=production` and one behind `awsLambdaAdapter()` answer as before.
