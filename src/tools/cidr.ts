import { defineTool } from "../core/tool";

export default defineTool({
  id: "cidr",
  name: "CIDR calculator",
  group: "numbers",
  title: "IPv4 and IPv6 CIDR and subnet calculator",
  description: "Network, broadcast, mask, wildcard and host count for IPv4 and IPv6 blocks. Test whether an address is inside, split into subnets, name reserved ranges.",
  blurb: "IPv4 and IPv6 ranges, masks, subnets and reserved blocks",
  aliases: ["subnet calculator", "ip calculator", "cidr to range", "netmask", "subnet mask", "wildcard mask", "ipv6 subnet", "ip range", "rfc 1918", "private ip", "is ip in range", "split subnet", "supernet"],
  kind: "bench",
  modes: [{ id: "calc", label: "Calculate", op: "cidr.calc" }],
  options: [
    { id: "check", label: "Is this address inside?", type: "text", default: "", placeholder: "192.168.11.20" },
    { id: "split", label: "Split into", type: "number", default: 4, min: 0, max: 65536, remember: true, help: "Number of equal subnets; 0 or 1 for none" },
  ],
  inputLabel: "Block or address",
  sample: "192.168.10.77/22",
  check: "192.168.11.255",
  related: ["number", "url", "headers"],
  prose: `Type a block in CIDR form (\`10.0.0.0/8\`, \`2001:db8::/32\`), an address with a dotted netmask (\`192.168.1.0 255.255.255.0\`), or a bare address, which is treated as a single-address block. If the address has host bits set, as \`192.168.10.77/22\` does, the tool says so and works on the block that contains it.

## What it shows

For IPv4: network and broadcast addresses, netmask and wildcard (the inverse mask that Cisco ACLs and some firewalls use), first and last usable host, the host count and the mask in binary. A /31 has two usable addresses and no broadcast, as RFC 3021 allows for point-to-point links; a /32 is one address.

For IPv6: the network, the last address, the address count (exact, using big integers, so a /0 shows all 2^128), how many /64 subnets fit, the fully expanded form and the reverse-DNS zone when the prefix falls on a nibble. Addresses are printed in the RFC 5952 short form: lower case, with the longest run of zero groups written as \`::\`.

## Testing and splitting

**Is this address inside?** checks one address against the block and gives its position. **Split into** divides the block into equal subnets; counts that are not a power of two are rounded up, and the first 256 are listed.

## Reserved ranges

The tool names the special-purpose block your range falls inside, or the ones it contains: RFC 1918 private networks, carrier-grade NAT (100.64.0.0/10), loopback, link-local, multicast, the documentation ranges, IPv6 unique local addresses (fc00::/7) and others from the IANA special-purpose registries, each with its RFC.`,
});
