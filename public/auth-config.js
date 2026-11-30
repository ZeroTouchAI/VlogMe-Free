// Public by design: a Google OAuth *Client ID* identifies the app and is safe to commit.
// Never put a client secret in this repo (this app does not need one).
export const GOOGLE_CLIENT_ID = '289649937497-5nc24me53s1ur6151ggl1kabel7vglve.apps.googleusercontent.com';

// Optional. Turns on the "My Google Drive" upload button. This is a Google Cloud *API key* (not a secret:
// it is restricted to this site's address and to the Picker API in the Cloud console, so it is safe to commit).
// Leave empty and the Drive button stays hidden.
export const GOOGLE_API_KEY = '';
