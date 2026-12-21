# AI Providers

## Cilj

AI sloj mora biti modularan. Aplikacija ne sme da zavisi od jednog providera u UI i subtitle logici.

OpenAI i OpenRouter su API provider-i; oba koriste korisnikov API key koji se cuva van renderer-a.

Sva korisnicka podesavanja za AI nalaze se u posebnoj AI connector sekciji Settings stranice.

## Trenutno stanje iz dokumentacije

OpenAI API referenca navodi Bearer autentikaciju preko API keys ili kratkotrajnih access token-a iz workload identity federation:

- https://developers.openai.com/api/reference/overview/

OpenAI production best practices naglasavaju da API key ne treba izlagati u browserima ili aplikacijama i da se tajne cuvaju server-side ili u key management sistemu:

- https://developers.openai.com/api/docs/guides/production-best-practices

Codex ima poseban auth model za Codex CLI:

- https://developers.openai.com/codex/auth

OpenRouter koristi Bearer token / API key auth i ima API referencu:

- https://openrouter.ai/docs/api/reference/authentication
- https://openrouter.ai/docs/api/reference/overview

OpenRouter takodje ima STT endpoint za transkripciju:

- https://openrouter.ai/docs/guides/overview/multimodal/stt
- https://openrouter.ai/docs/api/api-reference/transcriptions/create-audio-transcriptions

## Trenutno stanje implementacije

- OpenAI API-key provider ima runtime pozive za transcription, translation i subtitle polish.
- OpenAI transcription koristi `/v1/audio/transcriptions`, `verbose_json` i segment timestamp granularnost.
- OpenAI translation/polish koristi Responses API i structured output preko `text.format` JSON schema ugovora.
- Main process ima subtitle workflow servis koji iz videa ekstraktuje privremeni audio, poziva provider za transkripciju, prevod i opcioni polish, pa renderer-u vraca originalni i prevedeni track.
- OpenRouter ima runtime tok za transkripciju preko `/api/v1/audio/transcriptions`, kao i translation/polish preko `/api/v1/chat/completions`.
- Settings ucitava OpenAI poznate modele i OpenRouter katalog modela za odgovarajuce capability-je.
- Za OpenAI i OpenRouter API key je jedini podrzani auth tok. ChatGPT/Codex login se ne koristi za OpenAI API pozive.
- Za tekst postoje i lokalni CLI provider-i (Codex CLI, Claude Code, Cursor, experimental). Oni koriste login svog CLI-ja, a ne API key. Vidi "Lokalni CLI provider-i" ispod.

## Auth strategija

### OpenAI OAuth/login

Ne implementirati ChatGPT/Codex OAuth/login kao autentikaciju za OpenAI API. Zvanicna OpenAI dokumentacija navodi Platform API keys za opste OpenAI API pozive; Codex access token-i su namenjeni Enterprise automatizaciji, ne ovoj desktop aplikaciji.

### Codex CLI auth reuse

Na lokalnom sistemu moze postojati `~/.codex/auth.json`, ali aplikacija ne treba da cita taj fajl direktno kao production auth mehanizam.

Razlog:

- to je interni auth cache Codex CLI-a,
- format nije javni ugovor za ovu aplikaciju,
- moze se promeniti,
- moze imati security i policy implikacije.

Dozvoljeno za istrazivanje:

- proveriti da li Codex CLI nudi podrzan nacin da izlozi access token,
- proveriti da li je takav token validan za potrebne API pozive,
- dokumentovati ogranicenja.

### Fallback: OpenAI API key

Credential se cuva u main-process credential store-u koji koristi OS-backed Electron `safeStorage` encryption, ne u projektu i ne u Settings store-u.

### OpenRouter provider

OpenRouter je API provider preko Bearer token-a. Koristi se kao alternativni provider za:

- transcription preko `openai/whisper-large-v3` po default-u; trenutno vraca jedan segment za ceo audio jer taj endpoint ne vraca timing segmente,
- translation/polish preko izabranog chat modela,
- kasnije mozda TTS ako provider/model podrzi kvalitet koji treba.

## Lokalni CLI provider-i (experimental)

Lokalni provider-i pokrecu instalirani CLI i koriste njegovu prijavu:

- `codex_cli`: "Codex CLI (local)", komanda `codex`.
- `claude_code_cli`: "Claude Code (local)", komanda `claude`.
- `cursor_cli`: "Cursor CLI (local)", komanda `cursor-agent` ili `agent`.

Pravila:

- Samo tekst: translation, subtitle polish (ukljucujuci transcript correction) i summary. Transkripcija nije podrzana (`transcription: false`), pa ovi provider-i ne mogu biti provider za transkripciju.
- Svi imaju `authModes: ['local_cli']` i `experimental: true`. Nema tajne: nista se ne cuva u credential store-u, a "connected" znaci da je CLI pronadjen na racunaru.
- Tajtlisha nikad ne cita auth fajlove CLI-ja (`~/.codex/auth.json`, `~/.claude/*`). Samo pokrece binarni fajl.
- Nalazenje izvrsne datoteke: svi direktorijumi iz `PATH`, pa fallback: `~/.local/bin`, `~/.claude/local`, `~/.npm-global/bin`, `~/.bun/bin`, `~/.volta/bin`, `/usr/local/bin`, `/opt/homebrew/bin` i `~/.nvm/versions/node/*/bin` (najnovija verzija prva). GUI-pokrenuta Electron aplikacija cesto nema korisnikov shell PATH, zato fallback postoji.
- Na Windows-u traži se samo `<ime>.exe`. npm `.cmd` shim-ovi nisu podrzani (shell se ne koristi).
- Proces se pokrece bez shell-a, u privremenom direktorijumu koji se brise posle svakog zahteva. Stdout i stderr su ogranicen na 10 MB. Timeout: provera verzije i login statusa 5 s, lista modela 10 s, tekstualni zahtev 5 min. Iz ENV-a se uklanja `ELECTRON_RUN_AS_NODE`, a direktorijum izvrsne datoteke ide prvi u `PATH`.

Komande za tekstualni zahtev (prompt ide na stdin):

Codex CLI:

```text
codex exec --skip-git-repo-check --sandbox read-only --ephemeral --ignore-user-config --ignore-rules --color never -C <tmp> --output-schema <tmp>/schema.json -o <tmp>/out.txt [-m <model>] [-c model_reasoning_effort="<effort>"] -
```

Summary koristi istu komandu bez `--output-schema`. Odgovor se cita iz `-o` fajla. Lista modela je `codex debug models`, provera prijave `codex login status`.

`--ignore-user-config` je namerno: preskace korisnikovu konfiguraciju i MCP servere (brze, bez nuspojava). Prijava i dalje radi.

Claude Code:

```text
claude -p --output-format json --json-schema <schema> --system-prompt <instrukcije> --tools "" --no-session-persistence --safe-mode [--model <model>] [--effort <effort>]
```

Summary koristi istu komandu bez `--json-schema`. Prijava se proverava sa `claude auth status` (JSON polje `loggedIn`). `--bare` se ne koristi, jer preskace prijavu pretplatom. `none` i `minimal` se mapiraju na `low`. Modeli su CLI aliasi: `fable`, `opus`, `sonnet`, `haiku`.

Claude Code je uvek registrovan, u svim build-ovima (paketovanom i `pnpm dev`), ali je podrazumevano iskljucen. Korisnik ga ukljucuje u Settings > Connectors > Enabled connectors. Ispod njegovog reda uvek stoji upozorenje: korisenje Claude pretplate iz third-party aplikacije moze biti u suprotnosti sa Anthropic-ovim uslovima, Anthropic moze da ogranici ili zatvori nalog, a Tajtlisha ne snosi odgovornost; ukljucivanje je korisnikova odluka i odgovornost. Razlog: Anthropic ne dozvoljava third-party proizvodima da nude koriscenje Claude pretplate bez odobrenja. Nema env varijable za ukljucivanje; izbor se cuva u `aiConnector.enabledProviders`.

Iskljuceni konektor (`enabledProviders[id] === false`, ili podrazumevani iskljuceni provider) se ne pokrece:

- `getProviderStatus` vraca `enabled: false`, `connected: false` i poruku da je konektor iskljucen. Ne radi CLI detekcija i ne cita se kredencijal.
- `testConnection`, `listModels`, `connectProvider`, `transcribe`, `translateTexts`, `polishTexts` i `summarizeText` bacaju `PROVIDER_DISABLED`.
- `disconnectProvider` ostaje dostupan, pa korisnik moze da obrise kljuc iskljucenog konektora.
- Renderer ne nudi iskljucen provider ni u karticama ni u izboru za zadatke (`providers` u `useAppRuntime` sadrzi samo ukljucene).

Privatnost i greske:

- E-mail i organizacija iz `claude auth status` se nikad ne kopiraju u poruke ni logove.
- Greske CLI-ja se mapiraju: rate/usage limit na `PROVIDER_RATE_LIMITED`, prijava ili unauthorized na `PROVIDER_AUTH_FAILED`, ostalo na `PROVIDER_REQUEST_FAILED`. Detalj je poslednjih 300 karaktera teksta CLI-ja, bez e-mail adresa. Ceo prompt se ne prikazuje.

## Cursor

Oba konektora su eksperimentalna, podrazumevano iskljucena i namenjena samo tekstu.
U Settings > Connectors ukljuciti zeljeni konektor, pa ga izabrati za prevod ili sazetak.
Oba salju tekst Cursoru. Koriste podesavanja rezonovanja izabranog modela.

- `cursor_cli` koristi [Cursor CLI](https://cursor.com/install). Prijava je `agent login`.
  Provera cita `isAuthenticated` iz `agent status --format json`, modeli dolaze iz `agent models`.
  Zahtev ide preko stdin u `agent --print --mode ask --output-format text [--model ID]`.
  Ask ogranicava izmene, ali nije garancija izolacije od lokalnih podataka.
- `cursor` koristi [Cloud Agents API v1](https://docs.grok.com/build/agents-window/cloud-agent/api/endpoints.md)
  direktno, sa korisnickim API kljucem u credential store-u. Provera i lista modela koriste
  `GET /v1/models`. Svaki zahtev pokrece zasebnog agenta preko `POST /v1/agents` bez repozitorijuma
  i okruzenja. Tajtlisha proverava `GET /v1/agents/{id}/runs/{runId}` i prihvata samo rezultat
  zavrsenog posla (FINISHED). Nakon prekida ili isteka pet minuta pokusava da otkaze poznati
  aktivni posao. Na kraju pokusava da arhivira agenta. Ako veza pukne, posao moze ostati aktivan.
  Koriscenje moze da se naplati. Arhiviranje ne brise tekst iz razgovora.

## Provider capability model

Svaki provider mora eksplicitno da prijavi sta podrzava.

```ts
type AiProviderId = 'openai' | 'openrouter' | 'codex_cli' | 'claude_code_cli' | 'cursor_cli' | 'cursor';

type AuthMode =
  | 'oauth_or_chatgpt_login'
  | 'api_key'
  | 'codex_auth_experimental'
  | 'local_cli';

type AiProviderCapabilities = {
  detectLanguage: boolean;
  transcription: boolean;
  segmentTimestamps: boolean;
  wordTimestamps: boolean;
  translation: boolean;
  subtitlePolish: boolean;
  textToSpeech: boolean;
  summary: boolean;
};
```

### Sazetak videa (summary)

Opcioni, korisnicki ukljucen korak. Kada je `summary.enabled`, Editor prikazuje dugme Summarize. Main salje
transkript (originalni tekst caption-a unutar trim-a, vremena relativna na pocetak trim-a, format `[m:ss] tekst`)
aktivnom provideru sa sistemskim promptom iz podesavanja i vraca obican tekst.

- Kanal: `workflow:summarize` (job, moze da se otkaze), stage `summarizing`.
- Model: `summary.modelByProvider[provider]`, pa `textModelByProvider[provider]`, pa default providera.
- Thinking effort: `summary.reasoningEffort`. `default` ne salje parametar (radi i sa modelima bez reasoning-a);
  ostale vrednosti (`none` ... `max`) idu kao `reasoning.effort` (OpenAI Responses API i OpenRouter). Koje
  vrednosti model prihvata zavisi od modela; nepodrzanu vrednost provider odbije i korisnik vidi poruku API-ja.
- Rezultat se ne cuva u projektu; ostaje u Editoru dok se ne otvori drugi projekat.

## AI connector settings

AI connector je UI i konfiguracioni sloj iznad provider interfejsa.

Mora podrzati:

- izbor aktivnog providera,
- prikaz podrzanih capability-ja,
- izbor auth metoda po provideru,
- connect/disconnect,
- test connection,
- masked credential status,
- brisanje credential-a,
- izbor modela za transkripciju,
- izbor modela za prevod i subtitle polish,
- default target language,
- auto-detect input language on/off,
- conservative polish on/off,
- social caption polish on/off,
- max chars per line,
- max lines per caption.

AI connector mora jasno odvojiti:

- tajne, koje idu u credential store,
- obicna podesavanja, koja idu u settings store,
- provider runtime status, koji se dobija iz provider registry-ja.

Provider konekcija ne sme zavisiti od UI jezika aplikacije.

## Core AI tipovi

```ts
type LanguageCode = string;

type TranscriptSegment = {
  id: string;
  startMs: number;
  endMs: number;
  text: string;
  language: LanguageCode;
  confidence?: number;
};

type SubtitleTrackKind = 'original' | 'translation';

type SubtitleTrack = {
  id: string;
  kind: SubtitleTrackKind;
  language: LanguageCode;
  sourceLanguage?: LanguageCode;
  targetLanguage?: LanguageCode;
  segments: TranscriptSegment[];
};

type TranscriptionRequest = {
  audioPath: string;
  audioFormat: 'wav' | 'mp3' | 'm4a';
  expectedLanguage?: LanguageCode;
  autoDetectLanguage: boolean;
  clipDurationMs: number;
};

type TranscriptionResult = {
  detectedLanguage: LanguageCode;
  text: string;
  segments: TranscriptSegment[];
  providerMetadata?: unknown;
};

type TranslationRequest = {
  sourceLanguage: LanguageCode;
  targetLanguage: LanguageCode;
  segments: TranscriptSegment[];
  preserveTiming: true;
};

type SubtitlePolishRequest = {
  track: SubtitleTrack;
  mode: 'conservative' | 'social_caption';
  maxCharsPerLine: number;
  maxLinesPerCaption: 1 | 2;
};
```

## Provider interfejs

```ts
type AiProvider = {
  id: AiProviderId;
  displayName: string;
  authModes: AuthMode[];
  capabilities: AiProviderCapabilities;
  listModels?(capability: keyof AiProviderCapabilities): Promise<string[]>;
  testConnection(): Promise<{ ok: boolean; message?: string }>;
  connect(authMode: AuthMode): Promise<void>;
  disconnect(): Promise<void>;
  detectLanguage?(request: TranscriptionRequest): Promise<LanguageCode>;
  transcribe(request: TranscriptionRequest): Promise<TranscriptionResult>;
  translate(request: TranslationRequest): Promise<SubtitleTrack>;
  polishSubtitles(request: SubtitlePolishRequest): Promise<SubtitleTrack>;
};
```

## Timestamp fallback

Ako provider vrati samo tekst bez segment ili word timestamp-a:

1. App generise provisional segmente po trajanju klipa i duzini teksta.
2. Segmente oznacava kao low confidence.
3. UI jasno dozvoljava rucno popravljanje timing-a.
4. Export ne sme da puca zbog nedostatka provider timestamp-a.

## Srpski: ekavica i ijekavica

Whisper mesa srpski, hrvatski i bosanski i ekavski govor cesto pise ijekavski (mjesto, podsjetimo), a ponekad ga oznaci kao bosanski ili hrvatski. Transcription prompt to ne popravlja pouzdano (provereno na stvarnom klipu sa `whisper-1`).

- Srpski transkript (`sr-Latn`, `sr-Cyrl`) se odmah posle transkripcije konvertuje u ekavicu preko recnika cestih jat osnova (`src/main/ai/serbian-variant.ts`). Menja se tekst reci, ne timing; vlastita imena sa velikim slovom (Rijeka, Bijeljina, Prijedor) ostaju.
- AI korekcija, prevod i polish na srpski dobijaju eksplicitno ekavsko pravilo; korekcija tretira ijekavske oblike kao gresku pisanja.
- Ako video kontekst ili korisnicke instrukcije pominju ijekavicu, sve ostaje ijekavski. Ako pominju ekavicu, transkript prepoznat kao `bs` ili `hr` se tretira kao srpski.

## Auth spike acceptance criteria

OpenAI OAuth/login moze postati default samo ako:

- postoji stabilan public flow,
- flow radi bez citanja privatnih Codex cache fajlova,
- token pristupa potrebnim AI endpoint-ima,
- refresh token ili session renewal radi,
- moze da se objasni korisniku bez komplikovanog setup-a,
- nema ocigledan policy/security rizik.

Ako ovo ne prodje, MVP koristi OpenAI API key i OpenRouter API key kao podrzane provider tokove.
