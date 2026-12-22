// THE LETTER. This is the only file to edit when the AI letter is written.
//
// 1. Replace the subject and body below.
// 2. Change ready to true. Until then the app shows the text as a draft and won't copy it.
//
// The app adds the greeting ("Dear Senator Cruz,") and the sign-off (the person's
// district and email address), so leave those out of the body.
// {state} and {district} are filled in, e.g. "Texas" and "Texas's 34th district".
window.LETTER = {
  ready: false,
  subject: "[Subject line about AI, to be written]",
  body: `[Letter about AI, to be written.]

I live in {district}, and I am writing to ask you to [the ask].`,
};
