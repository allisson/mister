import type { Port } from "../apps/web/src/game/connection";
import { serve } from "../apps/web/src/game/serve";
import { GameService } from "../apps/web/src/game/service";
import { testHandlers } from "../packages/simulation/src/scenario";
import { MisterStorage } from "../packages/storage/src";

// The game's own Worker with the synthetic commands, until the real ones exist.
serve(self as unknown as Port, new GameService(new MisterStorage(), testHandlers));
