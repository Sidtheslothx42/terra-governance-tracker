// Chain configuration. Read-only public endpoints; no wallet, no keys.
(function (root) {
  "use strict";
  root.TG_CONFIG = {
    siteUrl: "https://sidtheslothx42.github.io/terra-governance-tracker/",
    refreshMs: 60000,
    deepstateValidator: "terravaloper1re2zywqcy5j9a55mzln0c8wya35qluen2w5vnr",
    chains: {
      luna: {
        key: "luna", label: "LUNA", name: "Terra 2.0", chainId: "phoenix-1", denom: "LUNA",
        // Browser endpoints need CORS. Ordered by preference.
        lcds: [
          "https://terra-rest.publicnode.com",
          "https://terra-lcd.publicnode.com",
          "https://terra2-api.meshrpc.com",
          "https://terra-api.cosmosrescue.dev:8443"
        ],
        snapshot: "data/luna.json",
        explorerProposal: "https://www.mintscan.io/terra/proposals/",
        explorerAccount: "https://www.mintscan.io/terra/address/",
        explorerValidator: "https://www.mintscan.io/terra/validators/",
        explorerName: "Mintscan",
        priceId: "terra-luna-2"
      },
      lunc: {
        key: "lunc", label: "LUNC", name: "Terra Classic", chainId: "columbus-5", denom: "LUNC",
        lcds: [
          "https://terra-classic-lcd.publicnode.com",
          "https://lcd.terra-classic.hexxagon.io"
        ],
        snapshot: "data/lunc.json",
        explorerProposal: "https://finder.terraclassic.community/columbus-5/gov/",
        explorerAccount: "https://finder.terraclassic.community/columbus-5/account/",
        explorerValidator: "https://finder.terraclassic.community/columbus-5/staking/",
        explorerName: "Terra Classic Finder",
        priceId: "terra-luna"
      }
    }
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
