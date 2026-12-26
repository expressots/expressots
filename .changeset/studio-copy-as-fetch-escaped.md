---
"@expressots/studio": patch
---

"Copy as fetch()" gives code that stays whole wherever it is pasted: `<` and the line separators U+2028 and U+2029 in a recorded URL, header or body are written as escapes, so a recorded `</script>` cannot end the script of a page. A line break in a recorded content type can no longer end the comment that the copied `fetch()` or cURL command starts with.
