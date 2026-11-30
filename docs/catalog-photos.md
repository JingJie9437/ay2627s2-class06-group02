# Doctor and service photos

Admins can choose an optional photo in Add/Edit Doctor or Add/Edit Service. Saving the record applies the selected photo or queued removal. Existing records without a photo keep a circular initials/service fallback. Booking shows the corresponding circular image on the left of the name. No doctor accounts are created.

JPG, PNG and WebP inputs up to 5 MB are centre-cropped and converted in the browser to a 512px JPEG. The API independently accepts only validated JPG/PNG images up to 512 KB and 2048px per dimension. Only authenticated admins can write; patients can read active catalog photos. Photo bytes are served separately, never included in catalog JSON. Replacements overwrite one row; removing a photo preserves the clinic record. Deleting an eligible doctor cascades the photo. No third-party image host is used.

## Existing databases

Back up the chosen database and run the additive migration once, then restart the application. Do not run schema.sql or migration:reset over existing data.

```powershell
node --env-file=.env.dev scripts/migrate-catalog-photos.js
```

The migration adds only doctor_photos and service_photos and can be rerun. It does not alter existing users, services, doctors, schedules or appointments. New installations get these tables from schema.sql. For Safwan’s current local preview, the same migration has been applied only to the isolated port-55435 preview database; restart `npm run start:preview` to load the new API route. The original port-5432 database has not been changed.

If record creation succeeds but the photo upload fails, the dialog becomes Edit and retains the saved ID and prepared photo. Retry Save Changes to upload again without creating another doctor/service. Closing the dialog discards unsaved photo selection; a clinic record already created remains saved, as explained in the error.

## Verification on 1 December 2026

321 unit tests, 269 guarded HTTP integration tests and 74 QNext Chromium tests passed (664 total). This includes 11 new API tests and five new browser tests for catalog photos, creation, replacement/removal, validation, authorization and failed-upload retry without duplicate records. Application/test lint and changed-file formatting passed. The separate template browser suite was not rerun for this change. Both isolated port-55435 test and preview databases received the additive migration; the original port-5432 database was untouched.
