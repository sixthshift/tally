# The Tally handbook

Tally keeps the gift cards a household shares on everyone's phone, with a balance kept right by logging each spend. It runs on your own server, and can't look balances up for you.

| You want to | Read |
|---|---|
| Judge the idea: who it's for, what it promises, what it refuses, what could sink it | [Intent](intent.md) |
| Set it up | [Quick start](../README.md#quick-start) for the commands, then [Deploying Tally](deploy.md) for the reasons and the failures |
| Join: someone sent you an invite | [If you were sent an invite](how-it-behaves.md#if-you-were-sent-an-invite) |
| Know what will happen before you do something | [How Tally behaves](how-it-behaves.md) |
| Fix something: a lost phone, a wrong balance, a spend that was refused | [When something goes wrong](troubleshooting.md) |
| Look up the exact rule | [Spec](spec.md) |
| See what's proposed next, and an agent's critique of the idea | [Roadmap](roadmap.md) |
| Change the code | [Architecture](architecture.md) for where things live, [Development](development.md) for running and testing |

## How far to trust it

Tally is at version 0.1.0. The pages here describe the code as read in December 2026. Nobody has recorded trying it on a real phone or at a real register, and [the tests can't stand in for that](architecture.md#what-the-tests-dont-show). The [spec's last section](spec.md#13-where-the-code-differs-today) lists where the code and the spec disagree.
