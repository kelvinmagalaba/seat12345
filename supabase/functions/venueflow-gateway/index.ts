import { gateway } from './relay.mjs'

// Requests are authenticated with independent relay tokens and native vendor signatures.
Deno.serve(gateway(Deno.env.toObject()))
