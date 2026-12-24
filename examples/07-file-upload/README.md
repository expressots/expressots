# 07-file-upload

File uploads with the `@FileUpload` decorator and Multer.

## Documentation

- [File upload guide](https://doc.expresso-ts.com/docs/guides/file-upload)
- [Decorators reference](https://doc.expresso-ts.com/docs/features/decorators)

## Quick start

```bash
npm install
cp .env.example .env
npm run dev
```

### Try it

```bash
curl -s -X POST http://localhost:3000/api/upload/avatar \
  -F 'avatar=@./path/to/image.png'
```

The endpoint takes one JPEG, PNG, GIF or WebP image of up to 5 MB and stores it in the `uploads/` directory under a random name. It answers 201:

```json
{
    "message": "File uploaded successfully",
    "filename": "<random name>",
    "originalname": "image.png"
}
```

Anything else answers 400 with the reason, and nothing is stored:

| Request      | Answer                                                                    |
| ------------ | ------------------------------------------------------------------------- |
| Over 5 MB    | `{"error":"File too large"}`                                              |
| Another type | `{"error":"Send a JPEG, PNG, GIF or WebP image"}`                         |
| Two files    | `{"error":"Too many files"}`                                              |
| No file      | a problem document: ``"detail":"Send a file in the form field `avatar`"`` |

The type is the one the request names, not one read from the file. Check the content before you serve a file or read it as an image.

## Tests

```bash
npm test
```

Tests send real uploads: images at and over the limit, other types, two files and none.
