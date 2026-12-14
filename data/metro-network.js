// Fixed minimal playable network for Metro Porto Tycoon (expand later with full data)
window.METRO_NETWORK_DATA = {
  "stations": [
    {
      "id": "M5726",
      "name": "Trindade",
      "lat": 41.15228,
      "lon": -8.609299,
      "routes": ["MA", "MB", "MC", "MD", "ME", "MF"]
    },
    {
      "id": "M5699",
      "name": "Bolhão",
      "lat": 41.14978,
      "lon": -8.605901,
      "routes": ["MA", "MB", "MC", "ME", "MF"]
    },
    {
      "id": "M5697",
      "name": "24 de Agosto",
      "lat": 41.1488,
      "lon": -8.598349,
      "routes": ["MA", "MB", "MC", "ME", "MF"]
    },
    {
      "id": "M5712",
      "name": "Heroísmo",
      "lat": 41.1467,
      "lon": -8.592978,
      "routes": ["MA", "MB", "MC", "ME", "MF"]
    },
    {
      "id": "M5703",
      "name": "Campanhã",
      "lat": 41.15054,
      "lon": -8.586245,
      "routes": ["MA", "MB", "MC", "ME", "MF"]
    },
    {
      "id": "M5708",
      "name": "Estádio do Dragão",
      "lat": 41.16072,
      "lon": -8.582416,
      "routes": ["MA", "MB", "ME", "MF"]
    },
    {
      "id": "M5706",
      "name": "Casa da Música",
      "lat": 41.16058,
      "lon": -8.628282,
      "routes": ["MA", "MB", "MC", "ME", "MF"]
    },
    {
      "id": "M5711",
      "name": "Francos",
      "lat": 41.16555,
      "lon": -8.636347,
      "routes": ["MA", "MB", "MC", "ME", "MF"]
    },
    {
      "id": "M5713",
      "name": "Lapa",
      "lat": 41.15711,
      "lon": -8.616723,
      "routes": ["MA", "MB", "MC", "ME", "MF"]
    },
    {
      "id": "M5704",
      "name": "Carolina Michaelis",
      "lat": 41.15858,
      "lon": -8.622246,
      "routes": ["MA", "MB", "MC", "ME", "MF"]
    }
  ],
  "lines": [
    {
      "id": "MA",
      "short": "A",
      "name": "Senhor de Matosinhos – Estádio do Dragão",
      "color": "#199FDA",
      "poly": "",
      "shapeDist": [],
      "stops": [
        {"id": "M5726", "distance": 0},
        {"id": "M5699", "distance": 500},
        {"id": "M5697", "distance": 1000},
        {"id": "M5712", "distance": 1500},
        {"id": "M5703", "distance": 2000},
        {"id": "M5708", "distance": 2500}
      ]
    },
    {
      "id": "MB",
      "short": "B",
      "name": "Póvoa – Estádio do Dragão",
      "color": "#E30613",
      "poly": "",
      "shapeDist": [],
      "stops": [
        {"id": "M5726", "distance": 0},
        {"id": "M5713", "distance": 400},
        {"id": "M5704", "distance": 800},
        {"id": "M5706", "distance": 1200},
        {"id": "M5711", "distance": 1600}
      ]
    }
  ]
};
