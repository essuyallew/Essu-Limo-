# Essu Limo Chauffeur: build from an iPhone, no copy and paste

## 1. Get the files into GitHub
1. Save `essu-driver-app-v2.zip` to the Files app (tap it, then Share, then Save to Files). Tap the zip in Files to unzip it.
2. On github.com tap **+ > New repository**. Name it `essu-driver-app`, tap **Create repository**.
3. On the new repo page tap the link **uploading an existing file**.
4. Tap **choose your files**, then **Browse**, open the unzipped folder, tap **Select**, select all the files, tap **Open**. Tap **Commit changes**.

## 2. Add your Supabase keys
1. Open `config.js` in the repo and tap the pencil icon.
2. Replace `YOUR-PROJECT` and `YOUR-ANON-KEY` with your values and tap **Commit changes**.

## 3. Open a cloud computer
Tap **Code > Codespaces > Create codespace on main**. A terminal appears at the bottom.

## 4. Type these commands, one at a time
    bash setup.sh
    eas login
    eas init
    eas build --platform ios --profile production

Say yes when asked. Sign in with your Apple Developer account when it asks and let Expo create the certificates. The build takes 15 to 30 minutes.

## 5. Send it to Apple
    eas submit --platform ios --latest

Then install TestFlight on your iPhone and test it. The App Store steps are in the earlier README (Part 4 and 5): create the app in App Store Connect first, with bundle ID `com.essulimo.chauffeur`.
