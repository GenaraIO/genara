/**
 * The OpenTofu root for machine and cluster. The bring-up around it is a sequence of steps with a
 * human in the loop, not one apply; those steps stand in KONZEPT.md, not in the rendered repository.
 */

export const TOFU_ROOT = 'operator-config/remote-server';

export const VERSIONS_TF = `terraform {
  required_version = ">= 1.11.0"

  # Upper bounds belong in a ROOT module, and every entry carries one. An entry without a version
  # constraint accepts ANY version of that provider — which is how a future major lands silently.
  # \`tls\` generates the bootstrap CA's private key; a changed default there is the most expensive
  # kind of quiet drift.
  required_providers {
    k3s = {
      # Installs and reads k3s over SSH with a Go SSH client compiled into the provider — so the
      # machine running tofu needs no ssh client and no POSIX shell.
      source  = "Striveworks/k3s"
      version = "~> 1.1"
    }
    tls = {
      source  = "hashicorp/tls"
      version = "~> 4.3"
    }
    local = {
      source  = "hashicorp/local"
      version = "~> 2.9"
    }
  }
}
`;

export const VARIABLES_TF = (slug: string): string => `variable "cluster_name" {
  description = <<-EOT
    Names the cluster, and therefore the kubeconfig context.

    This ADDRESSES STATE. Two clusters sharing a name means one kubeconfig entry overwrites the
    other, and the one that disappears does so without a message. Change it only as a migration.
  EOT
  type        = string
  default     = ${JSON.stringify(slug)}
}

variable "server_ip" {
  description = "Address of the control-plane node."
  type        = string
}

variable "ssh_user" {
  description = <<-EOT
    SSH user for the install.

    KNOWN WEAKNESS, and it is the provider's, not this configuration's: the k3s provider's auth
    block has no sudo or privilege-escalation field — only host, user, port, password, private key
    and host key. It runs the install commands directly as this user, so the user must effectively
    be uid 0. An unprivileged sudo user cannot be used, and a host hardened with
    "PermitRootLogin no" is incompatible with this path.

    Mitigation in place: key-only authentication. Recommended on the host:
    "PermitRootLogin prohibit-password". Dropping the weakness entirely means dropping this
    provider for a sudo-capable install path, and paying the shell-portability cost back.
  EOT
  type        = string
  default     = "root"
}

variable "ssh_private_key_path" {
  description = <<-EOT
    PATH to the private key, never its contents. The key belongs to the operator and appears
    nowhere in this repository — a path is safe to track, a key is not.
  EOT
  type        = string
}

variable "k3s_version" {
  description = "null on the first apply: the provider installs its default and records what it observed. Set it later to pin or upgrade deliberately."
  type        = string
  default     = null
}

variable "node_sysctls" {
  description = <<-EOT
    Kernel limits every node needs BEFORE k3s first starts. See nodes.tf for why the default is
    not empty.
  EOT
  type        = map(string)
  default = {
    "fs.inotify.max_user_instances" = "1024"
    "fs.inotify.max_user_watches"   = "1048576"
  }
}

variable "agent_nodes" {
  description = "Additional worker nodes. Empty means single-node."
  type = map(object({
    host = string
    user = optional(string, "root")
  }))
  default = {}

  validation {
    # "server" is the fixed key of the control-plane entry in local.nodes.
    condition     = !contains(keys(var.agent_nodes), "server")
    error_message = "The key \\"server\\" is reserved for the control-plane node."
  }
}
`;

export const NODES_TF = `# ---------------------------------------------------------------------------
#  ONE map over every node — control plane and agents together.
#
#  WHY THIS FILE EXISTS. The host-level resources (kernel limits, and anything else configuring
#  the MACHINE rather than the cluster) are the kind that gets wired to a single server address
#  while there is only one server, and then silently skips the second one. That is the most
#  expensive shape of mistake here, because of what the kernel limits do:
#
#    The kubelet tries to start its CSI plugin watcher EXACTLY ONCE, at start. If the inotify
#    instance limit is exhausted at that moment, the watcher fails silently and no CSI driver can
#    ever register — for the whole lifetime of that kubelet process. There is no retry. On a fresh
#    node with kernel defaults this does not show up immediately; it shows up when enough pods get
#    scheduled there. The symptom is a CSI driver "not found" and every pod with a CSI volume stuck
#    in Init forever — on ONE node, while the same workload runs fine next to it.
#
#  So the host resources iterate over local.nodes. A new node is added in ONE place and gets the
#  host setup with it.
# ---------------------------------------------------------------------------

locals {
  # The key "server" is FIXED. Host resources address their state by it, and a state-move block
  # cannot take a variable — the name is part of the contract.
  nodes = merge(
    {
      server = {
        host = var.server_ip
        user = var.ssh_user
      }
    },
    {
      for key, agent in var.agent_nodes : key => {
        host = agent.host
        user = agent.user
      }
    }
  )

  sysctl_content     = join("\\n", [for key, value in var.node_sysctls : "\${key} = \${value}"])
  sysctl_remote_path = "/etc/sysctl.d/90-\${var.cluster_name}.conf"
}

resource "terraform_data" "node_sysctls" {
  for_each = length(var.node_sysctls) > 0 ? local.nodes : {}

  # host and user are part of the trigger on purpose. Without them, pointing this root at a
  # DIFFERENT machine leaves the resource looking applied, and the new node keeps running on kernel
  # defaults — exactly the failure described above.
  triggers_replace = {
    content     = local.sysctl_content
    remote_path = local.sysctl_remote_path
    host        = each.value.host
    user        = each.value.user
  }

  connection {
    type        = "ssh"
    host        = each.value.host
    user        = each.value.user
    private_key = file(pathexpand(var.ssh_private_key_path))
  }

  provisioner "remote-exec" {
    inline = [
      "install -d -m 0755 /etc/sysctl.d",
      "printf '%s\\\\n' \${jsonencode(local.sysctl_content)} > \${local.sysctl_remote_path}",
      "sysctl --system",
    ]
  }
}
`;

export const MAIN_TF = `# The cluster itself.
resource "k3s_server" "this" {
  version = var.k3s_version

  auth = {
    host = var.server_ip
    user = var.ssh_user
    # pathexpand, because the provider opens this path directly with no shell involved — a leading
    # "~" would otherwise be taken as a literal directory name.
    private_key_file = pathexpand(var.ssh_private_key_path)
  }

  # A STRING, not an object: the provider takes the k3s config file's contents, so it is encoded
  # here. Measured — passing a map fails with "Inappropriate value for attribute config: string
  # required, but have object".
  config = yamlencode({
    node-name = var.cluster_name
    tls-san   = [var.server_ip]

    # The bundled ingress controller and load balancer are off. The load balancer especially:
    # exactly one allocator may hand out a service's external IP, and two of them fight over the
    # same address.
    disable = ["traefik", "servicelb"]

    # No CNI at first boot, on purpose. The network policy model this project's generated policies
    # are written against belongs to the CNI, so the default one must never come up first and start
    # carrying traffic without policy enforcement. Nodes stay NotReady until the CNI is installed —
    # that is expected, not a fault.
    flannel-backend        = "none"
    disable-network-policy = true

    # The node-local kubeconfig holds cluster-admin client certificates. Tofu never reads it by
    # path — the provider pulls credentials over SSH — so there is no reason for it to be readable
    # by anyone else.
    write-kubeconfig-mode = "0600"
  })

  # ORDERING, and it is not cosmetic: the kernel limits must be in place BEFORE the first k3s
  # start. Setting them afterwards does not heal a running node — see the CSI watcher note in
  # nodes.tf.
  depends_on = [terraform_data.node_sysctls]
}
`;

export const OUTPUTS_TF = `output "kubeconfig" {
  description = <<-EOT
    Admin kubeconfig. It carries a cluster-admin certificate and therefore bypasses both the
    identity provider and role-based access control — so it is the break-glass path, not the daily
    one. Write it out with a restrictive umask and keep it out of version control.
  EOT
  value       = k3s_server.this.kubeconfig
  sensitive   = true
}

output "cluster_name" {
  value = var.cluster_name
}
`;
