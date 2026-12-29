# The counter

Counts successful flashes and saved `.bin` files on the [website](../flasher/README.md#the-counter). Only the owner of the AWS account sees the numbers.

The page sends `flash 1.0.1` or `save 1.0.1` to a Lambda function with its own address, and the function adds 1 to a DynamoDB table. The table holds the day (UTC), the event, the version and the number, nothing else. The function writes only errors to its log, without the address of the visitor.

**Status: the stack runs since 2026-12-29** in `eu-central-1`, with `Concurrency=0` and without the budget alert. The website uses it.

## Setting it up

    aws cloudformation deploy --region eu-central-1 --stack-name overtone-counter --template-file counter/template.yaml --capabilities CAPABILITY_IAM --parameter-overrides Email=YOU@EXAMPLE.COM
    aws cloudformation describe-stacks --region eu-central-1 --stack-name overtone-counter --query 'Stacks[0].Outputs[0].OutputValue' --output text

Put the printed address in `COUNTER` in `flasher/make-site.mjs` and publish the site. `Email` gets the budget alert; without it there is no alert.

If the deployment fails because of `ReservedConcurrentExecutions`, the account has too low a limit to reserve any runs. Add `Concurrency=0` to the parameters, and the number of requests is then limited only by the account.

## Reading it

    node counter/show.mjs --region eu-central-1

The options go to the AWS CLI, so `--profile NAME` works too.

## What the numbers mean
- Flashes with `ft1d_flash.py` and from a local copy of the page are not counted, nor are visitors whose browser or network blocks the request.
- The address is public. The function checks the `Origin` header, which stops other websites but not someone who makes up requests, so the numbers are approximate.
- Every successful flash counts, also a second one on the same radio.

## Cost
Close to nothing at this traffic. The table takes 1 write a second and the address at most 10 requests a second, which limits the bill if someone floods it. With `Concurrency=0` only the limit of the whole account holds back the requests. The alert comes when Lambda and DynamoDB on the whole account cost more than `BudgetUSD` (1 USD) in a month; it does not stop anything. To switch the counter off at once, set the reserved concurrency of the function to 0.

## Removing it
Empty `COUNTER`, publish the site, then delete the stack. **This deletes the numbers too**, so run `show.mjs` first:

    aws cloudformation delete-stack --region eu-central-1 --stack-name overtone-counter

## Tests

    node counter/test.mjs
