import type { ConstraintMappings } from '../../src/index.js';

// The field rules genara/class-validator declares in its manifest; the SDK itself knows no library.
export const CLASS_VALIDATOR_CONSTRAINT_MAPPINGS: ConstraintMappings = {
  "minLength": {
    "typescript+class-validator": {
      "annotation": "MinLength",
      "annotationArgs": "{value}",
      "eachAnnotationArgs": "{value}, { each: true }"
    }
  },
  "maxLength": {
    "typescript+class-validator": {
      "annotation": "MaxLength",
      "annotationArgs": "{value}",
      "eachAnnotationArgs": "{value}, { each: true }"
    }
  },
  "pattern": {
    "typescript+class-validator": {
      "annotation": "Matches",
      "annotationArgs": "{value}",
      "eachAnnotationArgs": "{value}, { each: true }"
    }
  },
  "startsWith": {
    "typescript+class-validator": {
      "annotation": "Matches",
      "annotationArgs": "{regex}",
      "eachAnnotationArgs": "{regex}, { each: true }"
    }
  },
  "endsWith": {
    "typescript+class-validator": {
      "annotation": "Matches",
      "annotationArgs": "{regex}",
      "eachAnnotationArgs": "{regex}, { each: true }"
    }
  },
  "includes": {
    "typescript+class-validator": {
      "annotation": "Contains",
      "annotationArgs": "{value}",
      "eachAnnotationArgs": "{value}, { each: true }"
    }
  },
  "format:email": {
    "typescript+class-validator": {
      "annotation": "IsEmail",
      "eachAnnotationArgs": "{}, { each: true }"
    }
  },
  "format:uuid": {
    "typescript+class-validator": {
      "annotation": "IsUUID",
      "eachAnnotationArgs": "undefined, { each: true }"
    }
  },
  "format:url": {
    "typescript+class-validator": {
      "annotation": "IsUrl",
      "eachAnnotationArgs": "{}, { each: true }"
    }
  },
  "format:date-time": {
    "typescript+class-validator": {
      "annotation": "Matches",
      "annotationArgs": "/^([0-9]{4}-(02-(0[1-9]|1[0-9]|2[0-8])|(0[469]|11)-(0[1-9]|[12][0-9]|30)|(0[13578]|1[02])-(0[1-9]|[12][0-9]|3[01]))|([0-9]{2}(0[48]|[2468][048]|[13579][26])|([02468][048]|[13579][26])00)-02-29)T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](\\.[0-9]+)?(Z|[+-]([01][0-9]|2[0-3]):[0-5][0-9])$/u",
      "eachAnnotationArgs": "/^([0-9]{4}-(02-(0[1-9]|1[0-9]|2[0-8])|(0[469]|11)-(0[1-9]|[12][0-9]|30)|(0[13578]|1[02])-(0[1-9]|[12][0-9]|3[01]))|([0-9]{2}(0[48]|[2468][048]|[13579][26])|([02468][048]|[13579][26])00)-02-29)T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](\\.[0-9]+)?(Z|[+-]([01][0-9]|2[0-3]):[0-5][0-9])$/u, { each: true }"
    }
  },
  "format:date": {
    "typescript+class-validator": {
      "annotation": "Matches",
      "annotationArgs": "/^([0-9]{4}-(02-(0[1-9]|1[0-9]|2[0-8])|(0[469]|11)-(0[1-9]|[12][0-9]|30)|(0[13578]|1[02])-(0[1-9]|[12][0-9]|3[01]))|([0-9]{2}(0[48]|[2468][048]|[13579][26])|([02468][048]|[13579][26])00)-02-29)$/u",
      "eachAnnotationArgs": "/^([0-9]{4}-(02-(0[1-9]|1[0-9]|2[0-8])|(0[469]|11)-(0[1-9]|[12][0-9]|30)|(0[13578]|1[02])-(0[1-9]|[12][0-9]|3[01]))|([0-9]{2}(0[48]|[2468][048]|[13579][26])|([02468][048]|[13579][26])00)-02-29)$/u, { each: true }"
    }
  },
  "format:time": {
    "typescript+class-validator": {
      "annotation": "Matches",
      "annotationArgs": "/^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9](\\.[0-9]+)?)?$/u",
      "eachAnnotationArgs": "/^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9](\\.[0-9]+)?)?$/u, { each: true }"
    }
  },
  "format:ipv4": {
    "typescript+class-validator": {
      "annotation": "IsIP",
      "annotationArgs": "'4'",
      "eachAnnotationArgs": "'4', { each: true }"
    }
  },
  "format:ipv6": {
    "typescript+class-validator": {
      "annotation": "IsIP",
      "annotationArgs": "'6'",
      "eachAnnotationArgs": "'6', { each: true }"
    }
  },
  "format:hostname": {
    "typescript+class-validator": {
      "annotation": "IsFQDN",
      "annotationArgs": "{ require_tld: false }",
      "eachAnnotationArgs": "{ require_tld: false }, { each: true }"
    }
  },
  "minimum": {
    "typescript+class-validator": {
      "annotation": "Min",
      "annotationArgs": "{value}",
      "eachAnnotationArgs": "{value}, { each: true }"
    }
  },
  "maximum": {
    "typescript+class-validator": {
      "annotation": "Max",
      "annotationArgs": "{value}",
      "eachAnnotationArgs": "{value}, { each: true }"
    }
  },
  "multipleOf": {
    "typescript+class-validator": {
      "annotation": "IsDivisibleBy",
      "annotationArgs": "{value}",
      "eachAnnotationArgs": "{value}, { each: true }"
    }
  },
  "minItems": {
    "typescript+class-validator": {
      "annotation": "ArrayMinSize",
      "annotationArgs": "{value}"
    }
  },
  "maxItems": {
    "typescript+class-validator": {
      "annotation": "ArrayMaxSize",
      "annotationArgs": "{value}"
    }
  },
  "uniqueItems": {
    "typescript+class-validator": {
      "annotation": "ArrayUnique"
    }
  }
};
