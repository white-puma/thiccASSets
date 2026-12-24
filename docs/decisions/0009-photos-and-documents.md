# 9. Photos and documents

**Accepted**, 24 December 2026, for version 0.2.

## Why

A photo from a phone is several megabytes, often in Apple's HEIC format that most browsers cannot show, and says where it was taken. A file from anywhere can pretend to be something else. Both end up on a page that the whole household opens.

## What we chose

- **Files are kept on the disk, not in the database.** Each has a folder in `files/`, named by its ID, that no address leads to. Every request for one goes through the same check of who may see it as any other record.
- **What a file is comes from its content.** Its name and what the browser says about it are ignored.
- **Pictures are made anew.** The app keeps three copies: up to 4096 pixels, one that fills a screen, and a small square for lists. All are upright, and none has the hidden details of the original, such as the place and the camera. HEIC becomes JPEG. The original is not kept.
- **Only pictures and PDF files open in the browser.** Anything else can be added as a document, and is only ever saved, so no upload can act as a page of the app.
- **A process of its own reads each picture**, one at a time, and ends when it is done. It gives all its memory back, and a picture made to crash the program that reads it cannot stop the app.
- **Deleting takes effect at once, and the disk is cleared at night.** One job removes every folder that no asset has. A backup therefore never has a file vanish under it, and nothing stays behind if the server stops during an upload.

## What follows

- Somebody who wants the original of a photo has to keep it elsewhere.
- Other files, such as PDF, are stored exactly as they come, with whatever is hidden in them.
- A 12-megapixel iPhone photo takes about 500 MB of memory for a second. One of 48 megapixels takes about 1.5 GB for four seconds. With less, the app refuses the photo and keeps running. JPEG photos of either size take less than 250 MB.
- Every backup holds every photo and document again.
- The image contains [sharp](https://sharp.pixelplumbing.com) with libvips, and [libheif](https://github.com/strukturag/libheif) for HEIC. Libvips and libheif are under the LGPL.
