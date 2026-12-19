{
  lib,
  stdenv,
  fetchurl,
  fetchNpmDeps,
  nodejs,
  npmHooks,
  electron,
  util-linux,
  runtimeShell,
}:

stdenv.mkDerivation (finalAttrs: {
  pname = "osu-wave";
  version = "2.0.0";

  src = lib.cleanSourceWith {
    src = ../.;
    filter =
      path: _type:
      let
        name = baseNameOf (toString path);
      in
      !(builtins.elem name [
        ".git"
        ".github"
        "benchmarks"
        "dist"
        "docs"
        "gateway"
        "logs"
        "mobile"
        "preview"
        "tests"
      ]);
  };

  npmDeps = fetchNpmDeps {
    inherit (finalAttrs) src;
    hash = "sha256-HcDVzpSGvrXFTji54GXD1eseWP2SRj03xA4H1CWsiSs=";
  };

  # Every dependency is prebuilt in its npm tarball except Realm, whose install
  # script downloads an N-API addon. Scripts are disabled and the addon is
  # fetched explicitly below.
  npmFlags = [ "--ignore-scripts" ];
  dontNpmBuild = true;

  nativeBuildInputs = [
    nodejs
    npmHooks.npmConfigHook
  ];

  realmPrebuild = fetchurl {
    url = "https://static.realm.io/realm-js-prebuilds/20.2.0/realm-v20.2.0-napi-v6-linux-x64.tar.gz";
    hash = "sha256-6AhxyQj5ZsbnY85Xv0zLl45OhgczcvzeMg5j6D9SaTg=";
  };

  installPhase = ''
    runHook preInstall

    appdir=$out/share/osu-wave
    mkdir -p "$appdir"

    cp -r src scripts licenses "$appdir"
    cp package.json package-lock.json LICENSE README.md README.ru.md "$appdir"
    cp -r node_modules "$appdir/node_modules"

    # N-API addon used to read osu!lazer's client.realm
    tar -xzf "$realmPrebuild" -C "$appdir/node_modules/realm"

    # Electron takes the Wayland app_id and the X11 WM_CLASS from package.json's
    # desktopName (CHROME_DESKTOP); otherwise they fall back to "name" and no
    # longer match osu-wave.desktop and StartupWMClass. Keep "name" as is so
    # the profile stays in ~/.config/beatloop.
    node -e "const fs=require('fs'),p=process.argv[1],d=JSON.parse(fs.readFileSync(p,'utf8'));d.desktopName='osu-wave.desktop';fs.writeFileSync(p,JSON.stringify(d,null,2))" "$appdir/package.json"

    # Only needed to build release bundles, never at runtime
    rm -rf "$appdir/node_modules/electron"
    find "$appdir/node_modules" -xtype l -delete

    # src/pitch.js loads the patched Signalsmith build and main.cjs the icon
    (
      cd "$appdir"
      node scripts/stretch.cjs
      node scripts/mark.cjs
    )

    install -Dm644 "$appdir/dist/wave.png" "$out/share/icons/hicolor/256x256/apps/osu-wave.png"
    install -Dm644 packaging/linux/io.github.tohrumeow.osuwave.metainfo.xml \
      "$out/share/metainfo/io.github.tohrumeow.osuwave.metainfo.xml"

    install -Dm644 /dev/stdin "$out/share/applications/osu-wave.desktop" <<EOF
    [Desktop Entry]
    Type=Application
    Name=osu!wave
    Comment=Play music from local osu! beatmaps
    Exec=osu-wave %U
    Icon=osu-wave
    Terminal=false
    Categories=AudioVideo;Audio;Player;
    Keywords=osu;music;player;beatmaps;
    StartupWMClass=osu-wave
    EOF

    # Electron treats SIGINT/SIGHUP as "quit". A GUI player started from
    # nix run must survive Ctrl+C and closing the terminal, so detach it
    # into its own session. OSU_WAVE_FOREGROUND=1 keeps it attached for
    # debugging.
    mkdir -p "$out/bin"
    cat > "$out/bin/osu-wave" <<'EOF'
    #!${runtimeShell}
    if [ "''${OSU_WAVE_FOREGROUND:-}" = 1 ]; then
      exec ${electron}/bin/electron ${placeholder "out"}/share/osu-wave "$@"
    fi
    ${lib.getExe' util-linux "setsid"} ${electron}/bin/electron ${placeholder "out"}/share/osu-wave "$@" \
      </dev/null >/dev/null 2>&1 &
    EOF
    chmod +x "$out/bin/osu-wave"

    runHook postInstall
  '';

  meta = {
    description = "Local music player for osu!stable and osu!lazer";
    homepage = "https://github.com/tohrumeow/osu-wave";
    license = lib.licenses.mit;
    platforms = [ "x86_64-linux" ];
    mainProgram = "osu-wave";
  };
})
