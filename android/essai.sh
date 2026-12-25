#!/bin/bash
# Essai automatique dans un émulateur : ouvre l'appli, navigue aux flèches, ouvre un titre
set -e
mkdir -p captures
photo() { adb exec-out screencap -p > "captures/$1.png"; }
adb install cinehub.apk
adb logcat -c
adb shell am start -W -n fr.amaout.cinehub/.MainActivity
sleep 25; photo 1-accueil
adb shell input keyevent DPAD_DOWN; sleep 1
adb shell input keyevent DPAD_RIGHT; sleep 1; photo 2-fleches
adb shell input keyevent DPAD_CENTER; sleep 3; photo 3-fiche
adb shell input keyevent DPAD_CENTER; sleep 4; photo 4-regarder
adb shell dumpsys activity activities | grep -m1 -i resumedactivity || true
adb shell am start -n fr.amaout.cinehub/.MainActivity; sleep 3
adb shell input keyevent BACK; sleep 2; photo 5-retour
adb shell dumpsys activity activities | grep -m1 -i resumedactivity | tee captures/etat.txt
adb logcat -d -s AndroidRuntime:E chromium:E > captures/erreurs.txt
! grep -q "fr.amaout.cinehub" captures/erreurs.txt
