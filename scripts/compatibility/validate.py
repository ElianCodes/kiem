"""Check packed CLI reports with an independent JSON Schema 2020-12 validator."""
import json
import sys

from jsonschema import Draft202012Validator

with open(sys.argv[1], encoding="utf-8") as file:
    schema = json.load(file)
Draft202012Validator.check_schema(schema)
validator = Draft202012Validator(schema)
for report in json.load(sys.stdin):
    validator.validate(report)
