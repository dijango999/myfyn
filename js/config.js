// MyFyn configuration. Nothing secret lives here: the client ID is a public identifier
// for MyFyn's own Microsoft app registration (see SETUP.md).
export const CONFIG = {
  appName: 'MyFyn',
  version: '0.2.10',
  // Application (client) ID of the "MyFyn" app registration. Empty until it is registered;
  // the app then asks for it once on that device.
  clientId: '5247f7c7-b67d-4844-99dd-a3e894ac5566',
  authority: 'https://login.microsoftonline.com/consumers/oauth2/v2.0',
  // Least privilege: MyFyn can only read and write its own folder, OneDrive › Apps › MyFyn.
  scopes: 'openid profile offline_access User.Read Files.ReadWrite.AppFolder',
  graph: 'https://graph.microsoft.com/v1.0',
  // Key derivation (Argon2id via libsodium). Stored in the keyring so it can be raised later.
  kdf: { ops: 3, memMiB: 64 },
  lockAfterMinutes: 5,      // inactivity lock
  lockWhenHiddenSeconds: 60, // lock when the app has been in the background this long
  keepBackups: 30,
};
