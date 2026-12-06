# Photo Viewer User Guide

Browse your photo library, group photos into albums and add the names, dates and stories that make them easier to find again. Photo Viewer leaves the original image files intact.

## Sign in

Open the Photo Viewer address supplied by your administrator. Sign in with the email address and password they set for you. If you need a password reset or access to the site, contact your administrator. To sign out, open Settings and choose Logout.

## Browse and find photos

- Open Home and choose a folder. Folders can contain more folders, photos or both. Use the breadcrumb trail above the gallery to move back through the folders.
- Use your browser’s Back and Forward buttons to retrace the folders, searches, albums and photos you opened.
- Use the sort menu to order photos by name or date, browse the Timeline, or find photos that need annotation.
- Use the search box above the gallery to look across the library. Try a filename, folder name or words from a title, caption or story. Narrow the results with a date range or the Needs title, Needs caption and Needs story filters.
- When On This Day appears on Home, choose a photo to revisit a picture taken on the same calendar date in a previous year.

## Fill in missing thumbnails

- If thumbnails are blank in a folder, choose Generate Missing Thumbnails beside the photo count. The job covers photos directly in that folder, including photos beyond the visible page. Signed-in users can start this job.
- You can keep browsing or leave the folder while the job runs. Return to the folder to see its progress.

## View a photo

- Choose a thumbnail to open the Viewer. Select another thumbnail along the bottom, or use the left and right arrow keys to move between photos.
- Use Start slideshow to play through the current set of photos. Choose a slide interval and whether playback loops or stops at the last photo.
- Use Fullscreen for a larger view. The rotate buttons change the photo’s displayed orientation. Download original saves a copy of the source file.
- Open Show photo information to see details and annotations. On a keyboard, I toggles the information panel and Esc returns from the Viewer. In browser fullscreen, Esc may exit fullscreen first.

## Add details and stories

- In the information panel, select Title, Caption or Location to edit it. Press Enter or click outside the field to save.
- Use the date controls to enter a date taken when it is known. An entered date takes precedence over the camera date.
- Under People, start typing a name to find an existing tag or create one.
- Under Stories, write what you remember about the photo and choose Add Story. Command+Enter on Mac or Ctrl+Enter also submits a new story.

Annotation storage depends on the installation. Photo Viewer can store titles, captions and dates in companion XMP files and stories in companion story files, or keep them in the app’s data directory. It keeps comments, reactions and people tags in the app database.

## Make and share albums

- Open Albums and choose New Album. Give it a name and choose Private or Shared.
- Use Add to album in the Viewer to add a photo. Use the album control on a folder card to add that folder. A folder included this way contributes photos from its subfolders too.
- Open an album and select a photo to view it. The album owner and administrators can rename an album, change its visibility and remove items. Removing an item from an album leaves the source photo in the library.

Shared albums are visible to signed-in Photo Viewer users. Private albums are visible to their owner and administrators.

## React, comment and follow

- Use the reaction buttons to respond to a photo. In the comments section, choose Post to add a comment or Reply to answer an existing one.
- Turn on photo notifications with the bell in the information panel. Adding content to a photo can also follow it automatically.
- Open the Notifications bell in the top bar to review updates on followed photos. Select an update to open its photo.
- Open Activity to see recent library activity and annotation progress by folder.

## Manage the library

Administrators can open Settings to manage user accounts and see the configured library location.

- Under Thumbnails, choose Generate All Missing Thumbnails to fill the cache for the entire indexed library. The job continues after you close the browser and resumes after a server restart or once the library reconnects. You can use Pause and Resume, or Retry Failed after the job finishes.
- Under Indexing, choose Index Library to scan the library’s top level. Choose Index Including Subfolders for a one-time scan of the full folder tree. Settings shows scan progress, including when you return to it while a scan is running.
- If the photo library has moved, use Relocate Library in Settings where available. Relocation preserves existing photo IDs and annotations. Read the confirmation before using Clear Only or Clear + Re-index, which can remove photo-linked annotations.
- If a photo is missing, check that the folder is within the configured library and has been indexed. Ask your administrator to check the library location and scan status if you lack access to Settings’ library controls.

## Supported photo formats

Photo Viewer indexes JPEG, PNG, TIFF, Photoshop PSD and PSB, and RAW files with the extensions ARW, CR2, CR3, DNG, NEF, ORF, RAF and RW2. Preview availability depends on the image file and the image tools installed on the server.
