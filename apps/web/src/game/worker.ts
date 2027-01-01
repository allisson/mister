import { MisterStorage } from "@mister/storage";
import type { Port } from "./connection";
import { serve } from "./serve";
import { GameService } from "./service";

serve(self as unknown as Port, new GameService(new MisterStorage()));
