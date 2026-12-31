# The Wild Traverse · Dados do Planner

## Substituir um percurso

Substitui o GPX em `data/tracks/` mantendo o nome. O Planner lê os ficheiros no arranque. Reabre com rede após a publicação. O botão **Atualizar GPX** testa uma variante privada no dispositivo, sem alterar os ficheiros publicados.

- `skye-master.gpx` contém as oito etapas do Master. `skye-classic.gpx` conserva o percurso clássico.
- `skye-d6-valley.gpx` contém apenas a sexta etapa alternativa. A opção pelo vale reutiliza as outras etapas do Master e só aparece quando os extremos coincidem com os da etapa 6 dentro de 50 m.
- `knoydart-a.gpx` e `knoydart-b.gpx` contêm as travessias. Os ficheiros Inverie e Horseshoe são passeios opcionais.
- `whw-master.gpx`, `whw-beinn.gpx` e `whw-mam.gpx` são as três opções da West Highland Way.

Usa um track por dia, na ordem da caminhada, com nome e elevação em metros. Também podes usar um track único com um segmento por dia. Guarda os GPX sem waypoints. Os nomes vêm dos tracks. As notas opcionais em `routes.js` são usadas quando o nome e a ordem correspondem e o track não tem descrição.

## Catálogos e dados pessoais

`places.js` guarda alojamentos, parques, bothies e reabastecimento. Mantém os identificadores dos locais para preservar favoritos. O campo trail indica Skye (0), Knoydart (1), WHW (2) ou ligação entre trilhos (3). Etapas, distâncias e desvios são calculados pela posição, em função do percurso ativo.

As reservas e os cenários ficam no navegador. Não publiques dados pessoais. Os resumos antigos assinalados para revisão conservam os totais originais até abrires e atualizares o cenário.

Para testar, executa `python3 -m http.server 8000` na raiz e abre http://localhost:8000/#planner. A cópia HTML autónoma da Drive é independente. Os mapas de fundo requerem rede.
